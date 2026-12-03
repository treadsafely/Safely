import type Big from 'big.js';

import {
    FlameMintInvalidPlanError,
    FlameMintNothingToRefundError,
    FlameMintUnexpectedReserveError,
    FlameMintUnsupportedWalletError
} from './errors';
import type { IFlameMintBurnScriptEncoder } from './flame-mint-burn-script';
import type { BtcApiUtxo } from '../../api/btc';
import type { SignableBtcWallet } from '../../entities';
import { BtcAssetAmount } from '../../entities/asset';
import { btcNetworkConfig } from '../../entities/blockchain';
import type { MintCommitmentTx, MintNode, MintPlan, MintSignedTx } from '../../entities/flame-mint';
import { BtcAddress } from '../btc/btc-address';
import type { PsbtInput, PsbtOutput } from '../btc/btc-psbt-builder';
import { BtcPsbtBuilder } from '../btc/btc-psbt-builder';
import { BtcTxChainBuilder } from '../btc/btc-tx-chain-builder';
import { BtcXpub } from '../btc/btc-xpub';
import { BtcTxChainInsufficientFundsError } from '../btc/errors';
import type { BtcTxChainOutpoint, BtcTxChainOutput, BtcTxChainStep } from '../btc/types';
import { excludeDustUtxos, getUtxoTotal, utxoPathToStruct } from '../btc/utils';

// the xpub descriptor the BTC API scans covers only the receive (0) and change (1) chains
export const FLAME_MINT_RESERVE_CHAIN = 2;

export const FLAME_MINT_RESERVE_ADDRESS_INDEX = 0;

export const FLAME_MINT_BLOCKS_PER_PERIOD = 144;

const BPS = 10_000n;
const ZERO = BtcAssetAmount.fromWeiAmount(0n);

export function deriveFlameMintReserveAddress(wallet: SignableBtcWallet): string {
    return BtcXpub.deriveAddressAt(wallet.xpub, wallet.network, wallet.type, {
        change: FLAME_MINT_RESERVE_CHAIN,
        addressIndex: FLAME_MINT_RESERVE_ADDRESS_INDEX
    });
}

export type FlameMintCommitmentSpec = {
    plan: MintPlan;
    node: MintNode;
    periods: number;
    startHeight: number;
    feeRateSatVb: Big;
};

export class FlameMintCommitmentBuilder {
    public readonly reserveAddress: string;

    private readonly chainBuilder: BtcTxChainBuilder;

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
        const network = btcNetworkConfig[wallet.network];
        this.chainBuilder = new BtcTxChainBuilder(network, this.reserveAddress);
        this.psbtBuilder = new BtcPsbtBuilder(network);
    }

    public async signFromWallet(
        spec: FlameMintCommitmentSpec,
        walletUtxos: BtcApiUtxo[],
        reserveUtxos: BtcApiUtxo[]
    ): Promise<MintCommitmentTx[]> {
        const spendableWallet = excludeDustUtxos(walletUtxos, spec.feeRateSatVb);
        const spendableReserve = excludeDustUtxos(reserveUtxos, spec.feeRateSatVb);
        const inputs = [
            ...spendableWallet,
            ...spendableReserve.map(utxo => this.reserveInput(utxo))
        ];
        const paths = [
            ...spendableWallet.map(utxoPathToStruct),
            ...spendableReserve.map(() => this.reservePath)
        ];

        const [first, ...rest] = this.steps(spec);
        const reserve =
            rest.length > 0 ? this.chainBuilder.requiredFunding(rest, spec.feeRateSatVb) : null;

        const outputs = this.toPsbtOutputs(first.outputs);
        const reserveVout = outputs.length;
        if (reserve) {
            outputs.push({ address: this.reserveAddress, value: reserve.weiAmount });
        }
        outputs.push(...this.walletChange(inputs, outputs, first.lockTime, spec.feeRateSatVb));

        const psbt = this.psbtBuilder.buildPsbt({
            inputs,
            outputs,
            lockTime: first.lockTime,
            allowUnknownOutputs: true
        });
        const raw = await this.wallet.sign({
            psbt,
            utxos: paths.map(derivationPath => ({ derivationPath }))
        });
        const opening = { txid: psbt.id, rawTx: raw.toString('hex'), lockHeight: first.lockTime };

        if (!reserve) {
            return [opening];
        }
        const reserveOutpoint = { txid: psbt.id, vout: reserveVout, amount: reserve };
        return [opening, ...(await this.signChain(rest, reserveOutpoint, spec.feeRateSatVb))];
    }

    public async signFromReserve(
        spec: FlameMintCommitmentSpec,
        reserveUtxos: BtcApiUtxo[]
    ): Promise<MintCommitmentTx[]> {
        const spendable = excludeDustUtxos(reserveUtxos, spec.feeRateSatVb);
        if (spendable.length !== 1) {
            throw new FlameMintUnexpectedReserveError(
                `the reserve holds ${spendable.length} spendable outputs, expected one`
            );
        }
        const [utxo] = spendable;
        const input = {
            txid: utxo.txid,
            vout: utxo.vout,
            amount: BtcAssetAmount.fromWeiAmount(utxo.value)
        };
        return this.signChain(this.steps(spec), input, spec.feeRateSatVb);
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

    private reserveInput(utxo: BtcApiUtxo): PsbtInput {
        return {
            txid: utxo.txid,
            vout: utxo.vout,
            value: utxo.value,
            address: this.reserveAddress
        };
    }

    private get reservePath() {
        return { change: FLAME_MINT_RESERVE_CHAIN, addressIndex: FLAME_MINT_RESERVE_ADDRESS_INDEX };
    }

    private async signChain(
        steps: BtcTxChainStep[],
        input: BtcTxChainOutpoint,
        feeRateSatVb: Big
    ): Promise<MintCommitmentTx[]> {
        const chain = this.chainBuilder.build({ funding: input, steps, feeRateSatVb });

        const txs: MintCommitmentTx[] = [];
        for (const tx of chain) {
            const raw = await this.wallet.sign({
                psbt: tx.psbt,
                utxos: [{ derivationPath: this.reservePath }]
            });
            txs.push({ txid: tx.txid, rawTx: raw.toString('hex'), lockHeight: tx.step.lockTime });
        }
        return txs;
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

    private toPsbtOutputs(outputs: BtcTxChainOutput[]): PsbtOutput[] {
        return outputs.map(output =>
            'script' in output
                ? { script: output.script, value: output.amount.weiAmount }
                : { address: output.address, value: output.amount.weiAmount }
        );
    }

    private steps(spec: FlameMintCommitmentSpec): BtcTxChainStep[] {
        const { plan, node, periods, startHeight } = spec;
        if (plan.nodeId !== node.id) {
            throw new FlameMintInvalidPlanError(`plan targets ${plan.nodeId}, not ${node.id}`);
        }
        if (!Number.isInteger(periods) || periods <= 0) {
            throw new FlameMintInvalidPlanError(`${periods} is not a period count`);
        }

        const nodeFee = BtcAssetAmount.fromWeiAmount(
            (plan.burnPerPeriod.weiAmount * BigInt(node.commissionBps)) / BPS
        );
        const burn = plan.burnPerPeriod.sub(nodeFee);
        if (!burn.gt(ZERO)) {
            throw new FlameMintInvalidPlanError('the plan burns nothing per period');
        }
        const feeOutputs: BtcTxChainOutput[] = [];
        if (nodeFee.gt(ZERO)) {
            if (nodeFee.lt(BtcAddress.dustLimit(node.feeAddress))) {
                throw new FlameMintInvalidPlanError('the node fee per period is below dust');
            }
            feeOutputs.push({ address: node.feeAddress, amount: nodeFee });
        }

        return Array.from({ length: periods }, (_, index) => {
            const lockHeight = startHeight + index * FLAME_MINT_BLOCKS_PER_PERIOD;
            const script = this.burnScriptEncoder.encode({
                delegationKey: node.delegationKey,
                flameAddress: plan.flameAddress,
                lockHeight
            });
            return { lockTime: lockHeight, outputs: [{ script, amount: burn }, ...feeOutputs] };
        });
    }
}
