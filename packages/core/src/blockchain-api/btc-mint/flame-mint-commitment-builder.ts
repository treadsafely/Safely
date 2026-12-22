import Big from 'big.js';

import {
    FlameMintInsufficientFundsError,
    FlameMintInvalidPlanError,
    FlameMintNothingToRefundError,
    FlameMintUnsupportedWalletError
} from './errors';
import {
    assertFlameMintDuration,
    type IFlameMintBurnScriptEncoder
} from './flame-mint-burn-script';
import type { BtcApiUtxo } from '../../api/btc';
import type {
    BtcAsset,
    CryptoAssetAmount,
    IBtcSigningResource,
    SignableBtcWallet
} from '../../entities';
import { BtcAssetAmount } from '../../entities/asset';
import { btcNetworkConfig } from '../../entities/blockchain';
import type {
    MintCommitmentTx,
    MintFeeRates,
    MintNode,
    MintPlan,
    MintSignedTx
} from '../../entities/flame-mint';
import { BtcAddress } from '../btc/btc-address';
import type { PsbtInput, PsbtOutput } from '../btc/btc-psbt-builder';
import { BtcPsbtBuilder } from '../btc/btc-psbt-builder';
import { BtcXpub } from '../btc/btc-xpub';
import { BtcTxChainInsufficientFundsError } from '../btc/errors';
import { excludeDustUtxos, getUtxoTotal, utxoPathToStruct } from '../btc/utils';

// the xpub descriptor the BTC API scans covers only the receive (0) and change (1) chains
export const FLAME_MINT_RESERVE_CHAIN = 2;

export const FLAME_MINT_RESERVE_ADDRESS_INDEX = 0;

// a burn with one input, a P2WPKH node and change; signing measures the real size
export const FLAME_MINT_BURN_TX_VBYTES = 218;

// what a P2WPKH node pays for to spend its output and so pick the burn up
export const FLAME_MINT_NODE_INPUT_VBYTES = 68;

// relayed whatever the type of the node's address
const MIN_NODE_OUTPUT = BtcAddress.typeDustLimit('P2PKH');

// a remainder at or below this goes back to the wallet instead of into a last partial burn
const PARTIAL_BURN_FLOOR = BtcAddress.typeDustLimit('P2WPKH');

const ZERO = BtcAssetAmount.fromWeiAmount(0n);

// Flame ignores a burn of less than 1 sat per block, yet Bitcoin still destroys it
function minBurn(durationBlocks: number): BtcAssetAmount {
    return BtcAssetAmount.fromWeiAmount(BigInt(durationBlocks));
}

export function isFlameMintPartialBurn(
    amount: CryptoAssetAmount<BtcAsset>,
    durationBlocks: number
): boolean {
    return amount.gt(PARTIAL_BURN_FLOOR) && amount.gte(minBurn(durationBlocks));
}

export function flameMintNodeOutput(nodeOutputRateSatVb: Big): BtcAssetAmount {
    const spendCost = BtcAssetAmount.fromWeiAmount(
        nodeOutputRateSatVb.mul(FLAME_MINT_NODE_INPUT_VBYTES).round(0, Big.roundUp)
    );
    return spendCost.gt(MIN_NODE_OUTPUT) ? spendCost : MIN_NODE_OUTPUT;
}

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
    feeRates: MintFeeRates;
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

    public unlockSigning(): Promise<IBtcSigningResource> {
        return this.wallet.unlockSigning();
    }

    public async sign(
        signer: IBtcSigningResource,
        spec: FlameMintCommitmentSpec,
        walletUtxos: BtcApiUtxo[],
        reserveUtxos: BtcApiUtxo[]
    ): Promise<MintCommitmentTx[]> {
        this.validatePlan(spec);

        let funding = this.funding(walletUtxos, reserveUtxos, spec.feeRates.burnTxSatVb);

        const txs: MintCommitmentTx[] = [];
        for (let period = 0; ; period++) {
            const lockTime = spec.startHeight + period * spec.plan.durationBlocks;
            const full = this.periodOutputs(spec, lockTime, spec.plan.burnPerPeriod);
            const reserveChange = this.reserveChangeForNextPeriod(spec, funding, full, lockTime);
            if (reserveChange) {
                const outputs = [
                    ...full,
                    { address: this.reserveAddress, value: reserveChange.weiAmount }
                ];
                const tx = await this.signTx(signer, funding, outputs, lockTime);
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

            const lastBurn = this.affordableBurn(spec, funding, lockTime);
            if (!lastBurn) {
                throw new FlameMintInsufficientFundsError(
                    `${funding.total.weiAmount} sat does not fund a single burn`
                );
            }
            const last = this.periodOutputs(spec, lockTime, lastBurn);
            const change = this.walletChange(
                funding.inputs,
                last,
                lockTime,
                spec.feeRates.burnTxSatVb
            );
            txs.push(await this.signTx(signer, funding, [...last, ...change], lockTime));
            return txs;
        }
    }

    public async signReserveConsolidation(
        signer: IBtcSigningResource,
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
        const raw = await signer.sign({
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

    public async signRefund(
        signer: IBtcSigningResource,
        reserveUtxos: BtcApiUtxo[],
        feeRateSatVb: Big
    ): Promise<MintSignedTx> {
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
        const raw = await signer.sign({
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
        const spent = spec.plan.burnPerPeriod.add(this.nodeOutput(spec)).add(fee);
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
        const nextLockTime = lockTime + spec.plan.durationBlocks;
        return this.affordableBurn(spec, next, nextLockTime) ? change : null;
    }

    private affordableBurn(
        spec: FlameMintCommitmentSpec,
        funding: Funding,
        lockTime: number
    ): CryptoAssetAmount<BtcAsset> | null {
        const { burnPerPeriod, durationBlocks } = spec.plan;
        const outputs = this.periodOutputs(spec, lockTime, burnPerPeriod);
        const overhead = this.nodeOutput(spec).add(
            this.fee(funding.inputs, outputs, lockTime, spec)
        );
        if (funding.total.lte(overhead)) {
            return null;
        }
        const available = funding.total.sub(overhead);
        if (available.gte(burnPerPeriod)) {
            return burnPerPeriod;
        }
        return isFlameMintPartialBurn(available, durationBlocks) ? available : null;
    }

    private periodOutputs(
        spec: FlameMintCommitmentSpec,
        lockHeight: number,
        burn: CryptoAssetAmount<BtcAsset>
    ): PsbtOutput[] {
        const script = this.burnScriptEncoder.encode({
            flameAddress: spec.plan.flameAddress,
            lockHeight,
            durationBlocks: spec.plan.durationBlocks
        });
        return [
            { script, value: burn.weiAmount },
            // the first output that is not OP_RETURN carries the voting rights of the burn
            { address: spec.plan.nodeBtcAddress, value: this.nodeOutput(spec).weiAmount }
        ];
    }

    private nodeOutput({ feeRates }: FlameMintCommitmentSpec): BtcAssetAmount {
        return flameMintNodeOutput(feeRates.nodeOutputSatVb);
    }

    private validatePlan({ plan, node, startHeight }: FlameMintCommitmentSpec): void {
        if (plan.nodeBtcAddress !== node.btcAddress) {
            throw new FlameMintInvalidPlanError(
                `plan targets ${plan.nodeBtcAddress}, not ${node.btcAddress}`
            );
        }
        if (!Number.isInteger(startHeight) || startHeight < 0) {
            throw new FlameMintInvalidPlanError(`${startHeight} is not a block height`);
        }
        assertFlameMintDuration(plan.durationBlocks);
        if (plan.burnPerPeriod.lt(minBurn(plan.durationBlocks))) {
            throw new FlameMintInvalidPlanError('the plan burns less than 1 sat per block');
        }
    }

    private async signTx(
        signer: IBtcSigningResource,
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
        const raw = await signer.sign({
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
            spec.feeRates.burnTxSatVb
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
