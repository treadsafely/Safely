import type Big from 'big.js';

import {
    FlameMintInsufficientFundsError,
    FlameMintInvalidPlanError,
    FlameMintNothingToRefundError,
    FlameMintUnsupportedWalletError
} from './errors';
import type { IFlameMintBurnScriptEncoder } from './flame-mint-burn-script';
import type { BtcApiUtxo } from '../../api/btc';
import type { BtcAsset, CryptoAssetAmount, SignableBtcWallet } from '../../entities';
import { BtcAssetAmount } from '../../entities/asset';
import { btcNetworkConfig } from '../../entities/blockchain';
import type { MintCommitmentTx, MintNode, MintPlan, MintSignedTx } from '../../entities/flame-mint';
import { BtcAddress } from '../btc/btc-address';
import type { PsbtInput, PsbtOutput } from '../btc/btc-psbt-builder';
import { BtcPsbtBuilder } from '../btc/btc-psbt-builder';
import { BtcXpub } from '../btc/btc-xpub';
import { BtcTxChainInsufficientFundsError } from '../btc/errors';
import { excludeDustUtxos, getUtxoTotal, utxoPathToStruct } from '../btc/utils';

// the xpub descriptor the BTC API scans covers only the receive (0) and change (1) chains
export const FLAME_MINT_RESERVE_CHAIN = 2;

export const FLAME_MINT_RESERVE_ADDRESS_INDEX = 0;

export const FLAME_MINT_BLOCKS_PER_PERIOD = 144;

const BPS = 10_000n;
const ZERO = BtcAssetAmount.fromWeiAmount(0n);
// an OP_RETURN burn has no relay dust limit, but a zero burn mints nothing
const MIN_UNSPENDABLE_BURN = BtcAssetAmount.fromWeiAmount(1n);

export function deriveFlameMintReserveAddress(wallet: SignableBtcWallet): string {
    return BtcXpub.deriveAddressAt(wallet.xpub, wallet.network, wallet.type, {
        change: FLAME_MINT_RESERVE_CHAIN,
        addressIndex: FLAME_MINT_RESERVE_ADDRESS_INDEX
    });
}

export type FlameMintCommitmentSpec = {
    plan: MintPlan;
    node: MintNode;
    startHeight: number;
    feeRateSatVb: Big;
};

export type MintReserveConsolidation = MintSignedTx & {
    reserveUtxo: BtcApiUtxo;
};

type DerivationPath = { change: number; addressIndex: number };

type Funding = {
    inputs: PsbtInput[];
    paths: DerivationPath[];
    total: CryptoAssetAmount<BtcAsset>;
};

export class FlameMintCommitmentBuilder {
    public readonly reserveAddress: string;

    private readonly psbtBuilder: BtcPsbtBuilder;

    constructor(
        private readonly wallet: SignableBtcWallet,
        private readonly burnScriptEncoder: IFlameMintBurnScriptEncoder
    ) {
        if (wallet.isPrevTxsRequired) {
            throw new FlameMintUnsupportedWalletError(
                'minting needs a wallet that signs in software'
            );
        }
        this.reserveAddress = deriveFlameMintReserveAddress(wallet);
        this.psbtBuilder = new BtcPsbtBuilder(btcNetworkConfig[wallet.network]);
    }

    public async sign(
        spec: FlameMintCommitmentSpec,
        walletUtxos: BtcApiUtxo[],
        reserveUtxos: BtcApiUtxo[]
    ): Promise<MintCommitmentTx[]> {
        this.validatePlan(spec);

        let funding = this.funding(walletUtxos, reserveUtxos, spec.feeRateSatVb);

        const txs: MintCommitmentTx[] = [];
        for (let period = 0; ; period++) {
            const lockTime = spec.startHeight + period * FLAME_MINT_BLOCKS_PER_PERIOD;
            const full = this.periodOutputsAboveDust(spec, lockTime, spec.plan.burnPerPeriod);
            if (!full) {
                throw new FlameMintInvalidPlanError('a full period burn is below dust');
            }

            const reserveChange = this.reserveChangeForNextPeriod(spec, funding, full, lockTime);
            if (reserveChange) {
                const outputs = [
                    ...full,
                    { address: this.reserveAddress, value: reserveChange.weiAmount }
                ];
                const tx = await this.signTx(funding, outputs, lockTime);
                txs.push(tx);
                funding = {
                    inputs: [
                        {
                            txid: tx.txid,
                            vout: outputs.length - 1,
                            value: reserveChange.weiAmount,
                            address: this.reserveAddress
                        }
                    ],
                    paths: [this.reservePath],
                    total: reserveChange
                };
                continue;
            }

            const outputs = this.finalOutputs(spec, funding, full, lockTime);
            if (!outputs) {
                throw new FlameMintInsufficientFundsError(
                    `${funding.total.weiAmount} sat does not fund a single burn`
                );
            }
            txs.push(await this.signTx(funding, outputs, lockTime));
            return txs;
        }
    }

    public async signReserveConsolidation(
        walletUtxos: BtcApiUtxo[],
        reserveUtxos: BtcApiUtxo[],
        feeRateSatVb: Big
    ): Promise<MintReserveConsolidation> {
        const funding = this.funding(walletUtxos, reserveUtxos, feeRateSatVb);
        if (funding.inputs.length === 0) {
            throw new FlameMintInsufficientFundsError('nothing to move into the reserve');
        }
        const fee = this.psbtBuilder.calculateFee(
            {
                inputs: funding.inputs,
                outputs: [{ address: this.reserveAddress, value: funding.total.weiAmount }]
            },
            feeRateSatVb
        );
        if (funding.total.lt(fee.add(BtcAddress.dustLimit(this.reserveAddress)))) {
            throw new FlameMintInsufficientFundsError(
                `${funding.total.weiAmount} sat does not cover moving it into the reserve`
            );
        }

        const value = funding.total.sub(fee);
        const psbt = this.psbtBuilder.buildPsbt({
            inputs: funding.inputs,
            outputs: [{ address: this.reserveAddress, value: value.weiAmount }]
        });
        const raw = await this.wallet.sign({
            psbt,
            utxos: funding.paths.map(derivationPath => ({ derivationPath }))
        });
        return {
            txid: psbt.id,
            rawTx: raw.toString('hex'),
            reserveUtxo: {
                txid: psbt.id,
                vout: 0,
                value: value.weiAmount.toString(),
                confirmations: 0,
                address: this.reserveAddress
            }
        };
    }

    public async signRefund(reserveUtxos: BtcApiUtxo[], feeRateSatVb: Big): Promise<MintSignedTx> {
        const spendable = excludeDustUtxos(reserveUtxos, feeRateSatVb);
        if (spendable.length === 0) {
            throw new FlameMintNothingToRefundError('reserve has no spendable outputs');
        }
        const total = getUtxoTotal(spendable);
        const inputs = spendable.map(utxo => this.reserveInput(utxo));
        const fee = this.psbtBuilder.calculateFee(
            { inputs, outputs: [{ address: this.wallet.address, value: total.weiAmount }] },
            feeRateSatVb
        );
        const minimum = fee.add(BtcAddress.dustLimit(this.wallet.address));
        if (total.lt(minimum)) {
            throw new FlameMintNothingToRefundError('reserve does not cover the refund fee');
        }

        const psbt = this.psbtBuilder.buildPsbt({
            inputs,
            outputs: [{ address: this.wallet.address, value: total.sub(fee).weiAmount }]
        });
        const raw = await this.wallet.sign({
            psbt,
            utxos: spendable.map(() => ({ derivationPath: this.reservePath }))
        });
        return { txid: psbt.id, rawTx: raw.toString('hex') };
    }

    private funding(
        walletUtxos: BtcApiUtxo[],
        reserveUtxos: BtcApiUtxo[],
        feeRateSatVb: Big
    ): Funding {
        const spendableWallet = excludeDustUtxos(walletUtxos, feeRateSatVb);
        const spendableReserve = excludeDustUtxos(reserveUtxos, feeRateSatVb);
        return {
            inputs: [...spendableWallet, ...spendableReserve.map(utxo => this.reserveInput(utxo))],
            paths: [
                ...spendableWallet.map(utxoPathToStruct),
                ...spendableReserve.map(() => this.reservePath)
            ],
            total: getUtxoTotal([...spendableWallet, ...spendableReserve])
        };
    }

    private reserveChangeForNextPeriod(
        spec: FlameMintCommitmentSpec,
        funding: Funding,
        full: PsbtOutput[],
        lockTime: number
    ): CryptoAssetAmount<BtcAsset> | null {
        const fee = this.fee(
            funding.inputs,
            [...full, { address: this.reserveAddress, value: 0n }],
            lockTime,
            spec
        );
        const spent = spec.plan.burnPerPeriod.add(fee);
        if (funding.total.lt(spent.add(BtcAddress.dustLimit(this.reserveAddress)))) {
            return null;
        }
        const change = funding.total.sub(spent);
        const next: Funding = {
            inputs: [
                {
                    txid: '00'.repeat(32),
                    vout: 0,
                    value: change.weiAmount,
                    address: this.reserveAddress
                }
            ],
            paths: [this.reservePath],
            total: change
        };
        const nextLockTime = lockTime + FLAME_MINT_BLOCKS_PER_PERIOD;
        const nextFull = this.periodOutputsAboveDust(spec, nextLockTime, spec.plan.burnPerPeriod);
        if (!nextFull || !this.finalOutputs(spec, next, nextFull, nextLockTime)) {
            return null;
        }
        return change;
    }

    private finalOutputs(
        spec: FlameMintCommitmentSpec,
        funding: Funding,
        full: PsbtOutput[],
        lockTime: number
    ): PsbtOutput[] | null {
        const fee = this.fee(funding.inputs, full, lockTime, spec);
        if (funding.total.lt(fee)) {
            return null;
        }
        const available = funding.total.sub(fee);
        if (available.gte(spec.plan.burnPerPeriod)) {
            return [
                ...full,
                ...this.walletChange(funding.inputs, full, lockTime, spec.feeRateSatVb)
            ];
        }
        return this.periodOutputsAboveDust(spec, lockTime, available);
    }

    private periodOutputsAboveDust(
        spec: FlameMintCommitmentSpec,
        lockHeight: number,
        amount: CryptoAssetAmount<BtcAsset>
    ): PsbtOutput[] | null {
        const { plan, node } = spec;
        const nodeFee = BtcAssetAmount.fromWeiAmount(
            (amount.weiAmount * BigInt(node.commissionBps)) / BPS
        );
        const burn = amount.sub(nodeFee);
        const script = this.burnScriptEncoder.encode({
            delegationKey: node.delegationKey,
            flameAddress: plan.flameAddress,
            lockHeight
        });
        if (burn.lt(this.burnDustLimit(script))) {
            return null;
        }
        const outputs: PsbtOutput[] = [{ script, value: burn.weiAmount }];
        if (node.commissionBps > 0) {
            if (nodeFee.lt(BtcAddress.dustLimit(node.feeAddress))) {
                return null;
            }
            outputs.push({ address: node.feeAddress, value: nodeFee.weiAmount });
        }
        return outputs;
    }

    private validatePlan({ plan, node, startHeight }: FlameMintCommitmentSpec): void {
        if (plan.nodeId !== node.id) {
            throw new FlameMintInvalidPlanError(`plan targets ${plan.nodeId}, not ${node.id}`);
        }
        if (!Number.isInteger(startHeight) || startHeight < 0) {
            throw new FlameMintInvalidPlanError(`${startHeight} is not a block height`);
        }
        const nodeFee = BtcAssetAmount.fromWeiAmount(
            (plan.burnPerPeriod.weiAmount * BigInt(node.commissionBps)) / BPS
        );
        if (!plan.burnPerPeriod.sub(nodeFee).gt(ZERO)) {
            throw new FlameMintInvalidPlanError('the plan burns nothing per period');
        }
        if (node.commissionBps > 0 && nodeFee.lt(BtcAddress.dustLimit(node.feeAddress))) {
            throw new FlameMintInvalidPlanError('the node fee per period is below dust');
        }
    }

    private burnDustLimit(script: Uint8Array): CryptoAssetAmount<BtcAsset> {
        const type = BtcAddress.scriptType(script);
        return type ? BtcAddress.typeDustLimit(type) : MIN_UNSPENDABLE_BURN;
    }

    private async signTx(
        funding: Funding,
        outputs: PsbtOutput[],
        lockTime: number
    ): Promise<MintCommitmentTx> {
        const psbt = this.psbtBuilder.buildPsbt({
            inputs: funding.inputs,
            outputs,
            lockTime,
            allowUnknownOutputs: true
        });
        const raw = await this.wallet.sign({
            psbt,
            utxos: funding.paths.map(derivationPath => ({ derivationPath }))
        });
        return { txid: psbt.id, rawTx: raw.toString('hex'), lockHeight: lockTime };
    }

    private fee(
        inputs: PsbtInput[],
        outputs: PsbtOutput[],
        lockTime: number,
        spec: FlameMintCommitmentSpec
    ): CryptoAssetAmount<BtcAsset> {
        return this.psbtBuilder.calculateFee(
            { inputs, outputs, lockTime, allowUnknownOutputs: true },
            spec.feeRateSatVb
        );
    }

    private reserveInput(utxo: BtcApiUtxo): PsbtInput {
        return {
            txid: utxo.txid,
            vout: utxo.vout,
            value: utxo.value,
            address: this.reserveAddress
        };
    }

    private get reservePath(): DerivationPath {
        return { change: FLAME_MINT_RESERVE_CHAIN, addressIndex: FLAME_MINT_RESERVE_ADDRESS_INDEX };
    }

    private walletChange(
        inputs: PsbtInput[],
        outputs: PsbtOutput[],
        lockTime: number,
        feeRateSatVb: Big
    ): PsbtOutput[] {
        const total = inputs.reduce(
            (sum, input) => sum.add(BtcAssetAmount.fromWeiAmount(BigInt(input.value))),
            ZERO
        );
        const spent = outputs.reduce(
            (sum, output) => sum.add(BtcAssetAmount.fromWeiAmount(output.value)),
            ZERO
        );
        const request = { inputs, lockTime, allowUnknownOutputs: true };

        const feeWithoutChange = this.psbtBuilder.calculateFee(
            { ...request, outputs },
            feeRateSatVb
        );
        if (total.lt(spent.add(feeWithoutChange))) {
            throw new BtcTxChainInsufficientFundsError(spent.add(feeWithoutChange), total);
        }

        const changeOutput = { address: this.wallet.address, value: 0n };
        const feeWithChange = this.psbtBuilder.calculateFee(
            { ...request, outputs: [...outputs, changeOutput] },
            feeRateSatVb
        );
        const minimum = spent.add(feeWithChange).add(BtcAddress.dustLimit(this.wallet.address));
        if (total.lt(minimum)) {
            return [];
        }
        return [{ ...changeOutput, value: total.sub(spent).sub(feeWithChange).weiAmount }];
    }
}
