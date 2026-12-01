import type { Transaction } from '@scure/btc-signer';
import { Script } from '@scure/btc-signer';
import type { BTC_NETWORK } from '@scure/btc-signer/utils.js';
import type Big from 'big.js';

import { BtcAddress } from './btc-address';
import type { PsbtOutput, PsbtRequest } from './btc-psbt-builder';
import { BtcPsbtBuilder } from './btc-psbt-builder';
import { BtcTxChainInsufficientFundsError, BtcTxChainInvalidStepError } from './errors';
import type { BtcTxChainOutpoint, BtcTxChainRequest, BtcTxChainStep, BtcTxChainTx } from './types';
import type { BtcAsset, CryptoAssetAmount } from '../../entities';
import { BtcAssetAmount } from '../../entities/asset';

const MAX_LOCK_TIME = 0xffffffff;
const OP_RETURN = 0x6a;
// the most widely relayed limit: Bitcoin Core before v30 and Knots reject larger data carriers
const MAX_NULL_DATA_SCRIPT_SIZE = 83;
const ZERO = BtcAssetAmount.fromWeiAmount(0n);
const ESTIMATION_INPUT: BtcTxChainOutpoint = { txid: '00'.repeat(32), vout: 0, amount: ZERO };

export class BtcTxChainBuilder {
    private readonly psbtBuilder: BtcPsbtBuilder;

    constructor(
        private readonly network: BTC_NETWORK,
        private readonly chainAddress: string
    ) {
        if (
            !BtcAddress.validate(chainAddress, network) ||
            BtcAddress.type(chainAddress) !== 'P2WPKH'
        ) {
            throw new Error('tx chain address must be P2WPKH');
        }
        this.psbtBuilder = new BtcPsbtBuilder(network);
    }

    private stepOutputsAmount(step: BtcTxChainStep): CryptoAssetAmount<BtcAsset> {
        return step.outputs.reduce<CryptoAssetAmount<BtcAsset>>(
            (sum, output) => sum.add(output.amount),
            ZERO
        );
    }

    private estimateNetworkFee(
        step: BtcTxChainStep,
        feeRateSatVb: Big
    ): CryptoAssetAmount<BtcAsset> {
        this.validateStep(step);
        return this.psbtBuilder.calculateFee(
            this.psbtRequest(ESTIMATION_INPUT, step, ZERO),
            feeRateSatVb
        );
    }

    public stepCost(step: BtcTxChainStep, feeRateSatVb: Big): CryptoAssetAmount<BtcAsset> {
        return this.stepOutputsAmount(step).add(this.estimateNetworkFee(step, feeRateSatVb));
    }

    public requiredFunding(
        steps: BtcTxChainStep[],
        feeRateSatVb: Big
    ): CryptoAssetAmount<BtcAsset> {
        return steps.reduce(
            (sum, step) => sum.add(this.stepCost(step, feeRateSatVb)),
            this.changeDustLimit
        );
    }

    public maxRepeats(
        funding: CryptoAssetAmount<BtcAsset>,
        step: BtcTxChainStep,
        feeRateSatVb: Big
    ): number {
        const cost = this.stepCost(step, feeRateSatVb);
        if (cost.eq(ZERO)) {
            throw new BtcTxChainInvalidStepError('step costs nothing, repeats are unbounded');
        }
        if (funding.lte(this.changeDustLimit)) {
            return 0;
        }
        const spendable = funding.sub(this.changeDustLimit);
        return Number(spendable.weiAmount / cost.weiAmount);
    }

    private assemble(
        input: BtcTxChainOutpoint,
        step: BtcTxChainStep,
        change: CryptoAssetAmount<BtcAsset>,
        prevTx?: Uint8Array
    ): Transaction {
        const prevTxs = prevTx ? new Map([[input.txid, prevTx]]) : undefined;
        return this.psbtBuilder.buildPsbt(this.psbtRequest(input, step, change), prevTxs);
    }

    public build({
        funding,
        fundingPrevTx,
        steps,
        feeRateSatVb
    }: BtcTxChainRequest): BtcTxChainTx[] {
        if (steps.length === 0) {
            throw new BtcTxChainInvalidStepError('chain has no steps');
        }

        const required = this.requiredFunding(steps, feeRateSatVb);
        if (funding.amount.lt(required)) {
            throw new BtcTxChainInsufficientFundsError(required, funding.amount);
        }

        const chain: BtcTxChainTx[] = [];
        let input = funding;
        let prevTx = fundingPrevTx;
        steps.forEach((step, index) => {
            const tx = this.buildStep(index, input, step, feeRateSatVb, prevTx);
            chain.push(tx);
            input = tx.change;
            // the txid excludes witnesses, so the unsigned serialization stands in for the signed parent
            prevTx = fundingPrevTx && tx.psbt.unsignedTx;
        });

        return chain;
    }

    private get changeDustLimit(): CryptoAssetAmount<BtcAsset> {
        return BtcAddress.dustLimit(this.chainAddress);
    }

    private buildStep(
        index: number,
        input: BtcTxChainOutpoint,
        step: BtcTxChainStep,
        feeRateSatVb: Big,
        prevTx: Uint8Array | undefined
    ): BtcTxChainTx {
        const networkFee = this.estimateNetworkFee(step, feeRateSatVb);
        const spent = this.stepOutputsAmount(step).add(networkFee);
        const required = spent.add(this.changeDustLimit);
        if (input.amount.lt(required)) {
            throw new BtcTxChainInsufficientFundsError(required, input.amount);
        }

        const change = input.amount.sub(spent);
        const psbt = this.assemble(input, step, change, prevTx);

        return {
            index,
            txid: psbt.id,
            psbt,
            step,
            input,
            change: { txid: psbt.id, vout: psbt.outputsLength - 1, amount: change },
            networkFee
        };
    }

    private validateStep(step: BtcTxChainStep): void {
        if (
            !Number.isInteger(step.lockTime) ||
            step.lockTime < 0 ||
            step.lockTime > MAX_LOCK_TIME
        ) {
            throw new BtcTxChainInvalidStepError(`invalid lock time ${step.lockTime}`);
        }
        if (step.outputs.length === 0) {
            throw new BtcTxChainInvalidStepError('step has no outputs');
        }
        step.outputs.forEach(output =>
            'script' in output
                ? this.validateScriptOutput(output.script, output.amount)
                : this.validateAddressOutput(output.address, output.amount)
        );
        const nullDataOutputs = step.outputs.filter(
            output => 'script' in output && this.isNullDataScript(output.script)
        );
        if (nullDataOutputs.length > 1) {
            throw new BtcTxChainInvalidStepError('step has more than one OP_RETURN output');
        }
    }

    private validateScriptOutput(script: Uint8Array, amount: CryptoAssetAmount<BtcAsset>): void {
        const type = BtcAddress.scriptType(script);
        if (type) {
            this.validateAboveDust(amount, BtcAddress.typeDustLimit(type), type);
            return;
        }
        if (!this.isNullDataScript(script)) {
            throw new BtcTxChainInvalidStepError(
                'script output is neither OP_RETURN nor a standard output type'
            );
        }
        if (script.length > MAX_NULL_DATA_SCRIPT_SIZE) {
            throw new BtcTxChainInvalidStepError(
                `OP_RETURN script of ${script.length} bytes exceeds ${MAX_NULL_DATA_SCRIPT_SIZE}`
            );
        }
    }

    private validateAddressOutput(address: string, amount: CryptoAssetAmount<BtcAsset>): void {
        if (!BtcAddress.validate(address, this.network)) {
            throw new BtcTxChainInvalidStepError(`invalid output address ${address}`);
        }
        this.validateAboveDust(amount, BtcAddress.dustLimit(address), address);
    }

    private validateAboveDust(
        amount: CryptoAssetAmount<BtcAsset>,
        dustLimit: CryptoAssetAmount<BtcAsset>,
        recipient: string
    ): void {
        if (amount.lt(dustLimit)) {
            throw new BtcTxChainInvalidStepError(
                `output ${amount.weiAmount} sat to ${recipient} is below dust`
            );
        }
    }

    private psbtRequest(
        input: BtcTxChainOutpoint,
        step: BtcTxChainStep,
        change: CryptoAssetAmount<BtcAsset>
    ): PsbtRequest {
        const outputs: PsbtOutput[] = step.outputs.map(output =>
            'script' in output
                ? { script: output.script, value: output.amount.weiAmount }
                : { address: output.address, value: output.amount.weiAmount }
        );
        outputs.push({ address: this.chainAddress, value: change.weiAmount });

        return {
            inputs: [
                {
                    txid: input.txid,
                    vout: input.vout,
                    value: input.amount.weiAmount,
                    address: this.chainAddress
                }
            ],
            outputs,
            lockTime: step.lockTime,
            allowUnknownOutputs: step.outputs.some(
                output => 'script' in output && this.isNullDataScript(output.script)
            )
        };
    }

    private isNullDataScript(script: Uint8Array): boolean {
        if (script[0] !== OP_RETURN) {
            return false;
        }
        try {
            return Script.decode(script)
                .slice(1)
                .every(op => op instanceof Uint8Array || typeof op === 'number');
        } catch {
            return false;
        }
    }
}
