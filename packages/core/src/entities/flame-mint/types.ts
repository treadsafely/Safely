import type {
    MintApiNodeAccent,
    MintApiScheduleCommitmentEndReason,
    MintApiScheduleCommitmentStatus
} from '../../api/flame-mint';
import type { BtcAsset, CryptoAssetAmount, FlameAsset } from '../asset';

export type MintCurrentPrice = {
    satsPerFlame: number | null;
};

export type MintNode = {
    id: string;
    name: string;
    emoji: string;
    accent: MintApiNodeAccent;
    activeSince: number;
    commissionBps: number;
    feeAddress: string;
    delegationKey: Uint8Array;
    minted: CryptoAssetAmount<FlameAsset>;
    delegatorsCount: number;
};

export type MintPlan = {
    nodeId: string;
    flameAddress: string;
    burnPerPeriod: CryptoAssetAmount<BtcAsset>;
};

export type MintTotals = {
    burnsCount: number;
    burned: CryptoAssetAmount<BtcAsset>;
    nodeFee: CryptoAssetAmount<BtcAsset>;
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
    nodeId: string;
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
