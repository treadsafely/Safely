import type { Transaction } from '@scure/btc-signer';
import type Big from 'big.js';

import type { BtcAsset, BtcAssetAmount, CryptoAssetAmount } from '../../entities';
import type { TransactionFeeCrypto } from '../shared';

export type BtcTransferRequest = BtcTransferRequestNotMax | BtcTransferRequestMax;

export type BtcTransferRequestNotMax = {
    type: 'not-max';
    recipientAddress: string;
    amount: BtcAssetAmount;
    feeType: BtcFeeType;
};

export type BtcTransferRequestMax = {
    type: 'max';
    recipientAddress: string;
    estimatedAmount: BtcAssetAmount;
    feeType: BtcFeeType;
};

export type BtcEstimation = {
    fee: TransactionFeeCrypto<BtcAsset>;
    feeType: BtcFeeType;
    txTargetBlock: number;
};

export enum BtcFeeType {
    FAST = 'FAST',
    SLOW = 'SLOW'
}

export type BtcTxChainOutput =
    | { address: string; amount: CryptoAssetAmount<BtcAsset> }
    | { script: Uint8Array; amount: CryptoAssetAmount<BtcAsset> };

export type BtcTxChainStep = {
    lockTime: number;
    outputs: BtcTxChainOutput[];
};

export type BtcTxChainOutpoint = {
    txid: string;
    vout: number;
    amount: CryptoAssetAmount<BtcAsset>;
};

export type BtcTxChainTx = {
    index: number;
    txid: string;
    psbt: Transaction;
    step: BtcTxChainStep;
    input: BtcTxChainOutpoint;
    change: BtcTxChainOutpoint;
    networkFee: CryptoAssetAmount<BtcAsset>;
};

export type BtcTxChainRequest = {
    funding: BtcTxChainOutpoint;
    fundingPrevTx?: Uint8Array;
    steps: BtcTxChainStep[];
    feeRateSatVb: Big;
};
