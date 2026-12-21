import type { MintScheduleCommitmentEndReason, MintScheduleCommitmentStatus } from '@safely/core';
import type { MintStatus } from '@safely/ux';

export type { MintStatus };

export type MintPlan = {
    burnPerDayBtc: number;
    durationBlocks: number;
    nodeBtcAddress: string;
};

export type MintStats = {
    mintedFlame: number;
    burnedBtc: number;
    averagePriceSats: number | null;
};

export type MintSetupSummary = MintStats & {
    burnCount: number;
};

export type MintSetup = {
    id: string;
    index: number;
    status: MintScheduleCommitmentStatus;
    plan: MintPlan;
    startedAt: number;
    endedAt: number | null;
    endReason: MintScheduleCommitmentEndReason | null;
    summary: MintSetupSummary;
};

export type MintHistoryEntry = {
    id: string;
    setupId: string;
    timestamp: number;
    burnedBtc: number;
    mintedFlame: number | null;
    priceSats: number | null;
    nodeBtcAddress: string;
};
