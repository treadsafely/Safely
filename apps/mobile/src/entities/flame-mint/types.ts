export type MintNodeColor = 'red' | 'aquamarine' | 'purple' | 'orange';

export type MintNode = {
    id: string;
    name: string;
    emoji: string;
    color: MintNodeColor;
    activeSince: number;
    commissionPercent: number;
    mintedFlame: number;
    delegatorsCount: number;
};

export type MintPlan = {
    burnPerDayBtc: number;
    nodeId: string;
};

export type MintStatus = 'none' | 'active' | 'stopped';

export type MintStats = {
    mintedFlame: number;
    burnedBtc: number;
    averagePriceSats: number | null;
};

export type MintState = {
    status: MintStatus;
    plan: MintPlan | null;
    stats: MintStats;
    reserveBtc: number;
    currentPriceSats: number;
};

export type MintSetupEndReason = 'changed' | 'stopped';

export type MintSetup = {
    id: string;
    index: number;
    plan: MintPlan;
    startedAt: number;
    endedAt: number | null;
    endReason: MintSetupEndReason | null;
};

export type MintSetupSummary = MintStats & {
    burnCount: number;
    nodeFeeBtc: number;
};

export type MintHistoryEntry = {
    id: string;
    setupId: string;
    timestamp: number;
    burnedBtc: number;
    mintedFlame: number;
    priceSats: number;
    nodeId: string;
};
