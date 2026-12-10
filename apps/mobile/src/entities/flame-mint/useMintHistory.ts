import { useMemo } from 'react';

import { useMintBurnsQuery } from '@safely/ux';

import { toMintHistoryEntry } from './mappers';

export function useMintHistory(setupId: string | null) {
    const query = useMintBurnsQuery(setupId);

    const entries = useMemo(() => (query.data ?? []).map(toMintHistoryEntry), [query.data]);

    return {
        entries,
        isLoading: query.isLoading,
        hasNextPage: query.hasNextPage,
        isFetchingNextPage: query.isFetchingNextPage,
        fetchNextPage: () => void query.fetchNextPage()
    };
}
