import { useMemo } from 'react';

import type { MintNode, MintScheduleCommitment } from '@safely/core';
import {
    useActiveMintWallet,
    useBtcBalance,
    useFlameMintOverview,
    useMintCurrentPriceQuery,
    useMintNodeList,
    useMintReserveBalanceQuery,
    type MintStatus
} from '@safely/ux';

import { amountToNumber, toMintSetups, toMintStats } from './mappers';
import type { MintPlan, MintSetup, MintStats } from './types';

type FlameMint = {
    status: MintStatus;
    isLoading: boolean;
    activeCommitment: MintScheduleCommitment | null;
    plan: MintPlan | null;
    setups: MintSetup[];
    stats: MintStats;
    reserveBtc: number;
    availableBtc: number;
    currentPriceSats: number | null;
    nodes: MintNode[];
};

export function useFlameMint(): FlameMint {
    const overview = useFlameMintOverview();
    const mintWallet = useActiveMintWallet();
    const price = useMintCurrentPriceQuery().data;
    const reserve = useMintReserveBalanceQuery().data;
    const walletBalance = useBtcBalance(mintWallet?.wallet ?? null).data;
    const nodes = useMintNodeList();

    return useMemo(() => {
        const setups = toMintSetups(overview.commitments);
        const activeSetup = setups.find(setup => setup.id === overview.activeCommitment?.id);
        const reserveBtc = reserve ? amountToNumber(reserve.total) : 0;
        const walletBtc = walletBalance ? walletBalance.display.relativeAmount.toNumber() : 0;

        return {
            status: overview.status,
            isLoading: overview.isLoading,
            activeCommitment: overview.activeCommitment,
            plan: activeSetup?.plan ?? null,
            setups,
            stats: toMintStats(overview.stats),
            reserveBtc,
            availableBtc: reserveBtc + walletBtc,
            currentPriceSats: price?.satsPerFlame ?? null,
            nodes
        };
    }, [overview, reserve, walletBalance, price, nodes]);
}
