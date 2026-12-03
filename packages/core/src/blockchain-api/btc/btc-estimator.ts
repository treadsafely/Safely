import type Big from 'big.js';

import type { Logger } from '@safely/sync';

import { BtcAddress } from './btc-address';
import { BtcPsbtBuilder } from './btc-psbt-builder';
import { BtcTransactionTemplate } from './btc-transaction-template';
import { BtcInsufficientFundsForFeeError } from './errors';
import type { BtcTransferRequest, BtcTransferRequestMax, BtcTransferRequestNotMax } from './types';
import { BtcFeeType } from './types';
import { excludeDustUtxos, getUtxoTotal } from './utils';
import type { BtcApi, BtcApiEstimatedFee, BtcApiUtxo } from '../../api/btc';
import type { BtcAsset, CryptoAssetAmount, SignableBtcWallet } from '../../entities';
import type { BtcAssetAmount } from '../../entities/asset';
import { btcNetworkConfig } from '../../entities/blockchain';
import { OutputsAreSpendingMoreThanInputsError } from '../../entities/errors/outputs-are-spending-more-than-inputs.error';
import type { IIdentifiable } from '../../utils';
import { abs, assertUnreachable, toBig } from '../../utils';

export type SpentUtxo = { txid: string; vout: number; value: string };

// Abort max send if the form-preview amount and the confirmation re-estimate differ
// by more than this. Fixed (not fee-proportional): a manipulated fee can't widen it.
const MAX_ESTIMATE_DRIFT_TOLERANCE_SAT = 10_000n;

export class BtcEstimator implements IIdentifiable {
    public readonly id: string;

    private readonly psbtBuilder: BtcPsbtBuilder;

    private readonly logger?: Logger;

    constructor(
        private readonly btcApi: BtcApi,
        private readonly wallet: SignableBtcWallet,
        logger?: Logger
    ) {
        this.id = `${this.constructor.name}:${this.btcApi.id}:${this.wallet.id.toString()}`;
        this.logger = logger?.child('BtcEstimator');
        this.psbtBuilder = new BtcPsbtBuilder(btcNetworkConfig[this.wallet.network]);
    }

    private async getFeeValue(
        feeType: BtcFeeType
    ): Promise<{ targetBlock: number; feeSatVb: Big }> {
        const feePrice = await this.btcApi.getFeePrice();

        const format = (v: BtcApiEstimatedFee) => ({
            targetBlock: v.target_block,
            feeSatVb: toBig(v.fee)
        });

        switch (feeType) {
            case BtcFeeType.FAST:
                return format(feePrice.fast_send);
            case BtcFeeType.SLOW:
                return format(feePrice.normal_send);
            default:
                assertUnreachable(feeType);
        }
    }

    public async getMaxSendAmount(
        request: Omit<BtcTransferRequestMax, 'type' | 'estimatedAmount'>,
        utxos: BtcApiUtxo[]
    ): Promise<BtcAssetAmount> {
        const { feeSatVb } = await this.getFeeValue(request.feeType);
        const inputs = this.selectSpendableUtxos(utxos, feeSatVb);
        const fee = this.estimateSendFee(request.recipientAddress, inputs, feeSatVb);

        return getUtxoTotal(inputs).sub(fee);
    }

    public async estimate(
        request: BtcTransferRequest,
        utxo: BtcApiUtxo[]
    ): Promise<BtcTransactionTemplate> {
        this.logger?.info('estimating transaction', {
            type: request.type,
            utxoCount: utxo.length
        });
        let result: BtcTransactionTemplate;

        switch (request.type) {
            case 'max':
                result = await this.estimateMax(request, utxo);
                break;
            case 'not-max':
                result = await this.estimateNotMax(request, utxo);
                break;
            default:
                assertUnreachable(request);
        }

        this.logger?.info('transaction estimated', {
            blockchain: result.blockchain,
            feeType: result.estimation.feeType,
            feeSat: result.estimation.fee.amount.weiAmount.toString(),
            targetBlock: result.estimation.txTargetBlock,
            inputs: result.inputs.length,
            hasChange: result.request.hasChange
        });
        return result;
    }

    private async estimateNotMax(
        request: BtcTransferRequestNotMax,
        utxos: BtcApiUtxo[]
    ): Promise<BtcTransactionTemplate> {
        if (request.amount.weiAmount <= 0n) {
            throw new Error('Amount must be greater than zero');
        }

        const { feeSatVb, targetBlock } = await this.getFeeValue(request.feeType);
        const inputs = this.selectSpendableUtxos(utxos, feeSatVb);
        const totalBalance = getUtxoTotal(inputs);

        if (totalBalance.lt(request.amount)) {
            throw new OutputsAreSpendingMoreThanInputsError('Not enough funds');
        }

        const feeNoChange = this.psbtBuilder.calculateFee(
            {
                inputs,
                outputs: [{ address: request.recipientAddress, value: request.amount.weiAmount }]
            },
            feeSatVb
        );

        if (totalBalance.lt(request.amount.add(feeNoChange))) {
            throw new BtcInsufficientFundsForFeeError('Not enough funds to cover the fee');
        }

        const feeWithChange = this.psbtBuilder.calculateFee(
            {
                inputs,
                outputs: [
                    { address: request.recipientAddress, value: request.amount.weiAmount },
                    { address: this.wallet.address, value: 1n }
                ]
            },
            feeSatVb
        );

        let fee: CryptoAssetAmount<BtcAsset>;
        let hasChange: boolean;

        const change = totalBalance.weiAmount - request.amount.weiAmount - feeWithChange.weiAmount; // might be negative
        if (change < BtcAddress.dustLimit(this.wallet.address).weiAmount) {
            fee = totalBalance.sub(request.amount);
            hasChange = false;
        } else {
            fee = feeWithChange;
            hasChange = true;
        }

        return new BtcTransactionTemplate(
            this.btcApi,
            this.wallet,
            {
                recipientAddress: request.recipientAddress,
                amount: request.amount,
                hasChange
            },
            inputs,
            {
                fee: { amount: fee, type: 'crypto' },
                feeType: request.feeType,
                txTargetBlock: targetBlock
            },
            this.logger
        );
    }

    private selectSpendableUtxos(utxos: BtcApiUtxo[], feeSatVb: Big): BtcApiUtxo[] {
        const spendable = excludeDustUtxos(utxos, feeSatVb);
        if (!spendable.length) {
            throw new OutputsAreSpendingMoreThanInputsError('No spendable UTXOs available');
        }
        return spendable;
    }

    private estimateSendFee(
        recipientAddress: string,
        utxos: BtcApiUtxo[],
        feeSatVb: Big
    ): BtcAssetAmount {
        const fee = this.psbtBuilder.calculateFee(
            { inputs: utxos, outputs: [{ address: recipientAddress, value: 1n }] },
            feeSatVb
        );

        if (getUtxoTotal(utxos).lt(fee)) {
            throw new BtcInsufficientFundsForFeeError(
                'Total balance is not enough to cover transaction fee'
            );
        }

        return fee;
    }

    private async estimateMax(
        request: BtcTransferRequestMax,
        utxos: BtcApiUtxo[]
    ): Promise<BtcTransactionTemplate> {
        if (request.estimatedAmount.weiAmount <= 0n) {
            throw new Error('Amount must be greater than zero');
        }

        const { feeSatVb, targetBlock } = await this.getFeeValue(request.feeType);
        const inputs = this.selectSpendableUtxos(utxos, feeSatVb);
        const fee = this.estimateSendFee(request.recipientAddress, inputs, feeSatVb);
        const totalBalance = getUtxoTotal(inputs);

        const amount = totalBalance.sub(fee);
        if (amount.weiAmount <= 0n) {
            throw new BtcInsufficientFundsForFeeError('Nothing left to send after the fee');
        }

        if (
            abs(request.estimatedAmount.weiAmount - amount.weiAmount) >
            MAX_ESTIMATE_DRIFT_TOLERANCE_SAT
        ) {
            throw new Error('Amount changed since it was estimated');
        }

        return new BtcTransactionTemplate(
            this.btcApi,
            this.wallet,
            {
                recipientAddress: request.recipientAddress,
                amount: totalBalance.sub(fee),
                hasChange: false
            },
            inputs,
            {
                fee: { amount: fee, type: 'crypto' },
                feeType: request.feeType,
                txTargetBlock: targetBlock
            },
            this.logger
        );
    }
}
