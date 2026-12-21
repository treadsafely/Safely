import { useMemo } from 'react';

import type { MintScheduleCommitment, MintStats } from '@safely/core';
import { summarizeMintCommitments } from '@safely/core';

import { useActiveMintWallet } from './api';
import { useMintCommitmentsQuery } from './queries';

export type MintStatus = 'unavailable' | 'none' | 'active' | 'stalled' | 'stopped';

export type FlameMintOverview = {
    status: MintStatus;
    activeCommitment: MintScheduleCommitment | null;
    commitments: MintScheduleCommitment[];
    stats: MintStats;
};

export function resolveActiveMintCommitment(
    commitments: MintScheduleCommitment[]
): MintScheduleCommitment | null {
    const [latest] = commitments;
    return latest && latest.status !== 'ended' ? latest : null;
}

export function resolveMintStatus(commitments: MintScheduleCommitment[]): MintStatus {
    const active = resolveActiveMintCommitment(commitments);
    if (active) {
        return active.status === 'stalled' ? 'stalled' : 'active';
    }
    return commitments.length > 0 ? 'stopped' : 'none';
}

export function useFlameMintOverview(): FlameMintOverview & { isLoading: boolean } {
    const mintWallet = useActiveMintWallet();
    const commitmentsQuery = useMintCommitmentsQuery();
    const commitments = commitmentsQuery.data;

    return useMemo(() => {
        const list = commitments ?? [];
        return {
            status: mintWallet ? resolveMintStatus(list) : 'unavailable',
            activeCommitment: resolveActiveMintCommitment(list),
            commitments: list,
            stats: summarizeMintCommitments(list),
            isLoading: commitmentsQuery.isLoading
        };
    }, [mintWallet, commitments, commitmentsQuery.isLoading]);
}
