import type Big from 'big.js';

import type {
    MintApiScheduleCommitmentEndReason,
    MintApiScheduleCommitmentStatus
} from '../../api/flame-mint';
import type { BtcAsset, CryptoAssetAmount, FlameAsset } from '../asset';
import type { BtcNetwork } from '../blockchain/btc';

export type MintCurrentPrice = {
    satsPerFlame: number | null;
};

export type MintFeeRates = {
    burnTxSatVb: Big;
    nodeOutputSatVb: Big;
};

export type MintNodeInput = {
    name: string;
    btcAddress: string;
    flameWallet: string;
};

export type MintNode = {
    name: string;
    btcAddress: string;
    flameWallets: string[];
    network: BtcNetwork;
    createdAt: number;
    isArchived: boolean;
};

export type MintPlan = {
    nodeBtcAddress: string;
    flameAddress: string;
    burnPerPeriod: CryptoAssetAmount<BtcAsset>;
    durationBlocks: number;
};

export type MintTotals = {
    burnsCount: number;
    burned: CryptoAssetAmount<BtcAsset>;
    minted: CryptoAssetAmount<FlameAsset>;
};

export type MintScheduleCommitmentStatus = MintApiScheduleCommitmentStatus;

export type MintScheduleCommitmentEndReason = MintApiScheduleCommitmentEndReason;

export type MintScheduleCommitment = {
    id: string;
    status: MintScheduleCommitmentStatus;
    plan: MintPlan;
    startedAt: number;
    endedAt: number | null;
    endReason: MintScheduleCommitmentEndReason | null;
    nextLockHeight: number | null;
    totals: MintTotals;
};

export type MintSignedTx = {
    txid: string;
    rawTx: string;
};

export type MintCommitmentTx = MintSignedTx & {
    lockHeight: number;
};

export type SignedMintScheduleCommitment = {
    id: string;
    plan: MintPlan;
    reserveAddress: string;
    replaces: string | null;
    txs: MintCommitmentTx[];
};

export type MintBurn = {
    txid: string;
    commitmentId: string;
    nodeBtcAddress: string;
    timestamp: number;
    burned: CryptoAssetAmount<BtcAsset>;
    minted: CryptoAssetAmount<FlameAsset> | null;
    satsPerFlame: number | null;
};

export type MintStats = {
    minted: CryptoAssetAmount<FlameAsset>;
    burned: CryptoAssetAmount<BtcAsset>;
    averageSatsPerFlame: number | null;
};
