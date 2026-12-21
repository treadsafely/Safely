import { skipToken, useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type {
    MintApiBurnsPage,
    MintApiScheduleCommitments,
    MintBurn,
    MintCurrentPrice,
    MintFeeRates,
    MintScheduleCommitment
} from '@safely/core';
import {
    mintBurnFromApi,
    mintCurrentPriceFromApi,
    mintFeeRatesFromApi,
    mintScheduleCommitmentFromApi
} from '@safely/core';

import { useActiveFlameMintApi, useActiveMintWallet } from './api';
import { flameMintKeys } from './keys';
import { QUERIES_REFETCH_INTERVAL, QUERIES_STALE_TIME, usePersistQuery } from '../../shared';

const BURNS_PAGE_SIZE = 30;

export function useMintCurrentPriceQuery() {
    const api = useActiveFlameMintApi();

    return useQuery<MintCurrentPrice>({
        queryKey: flameMintKeys.currentPrice(api?.id ?? '').toKey(),
        queryFn: api ? async () => mintCurrentPriceFromApi(await api.getCurrentPrice()) : skipToken,
        staleTime: QUERIES_STALE_TIME.ACTIVITY,
        refetchInterval: QUERIES_REFETCH_INTERVAL.TRANSACTION
    });
}

export function useMintFeeRatesQuery() {
    const api = useActiveFlameMintApi();

    return useQuery<MintFeeRates>({
        queryKey: flameMintKeys.feeRates(api?.id ?? '').toKey(),
        queryFn: api ? async () => mintFeeRatesFromApi(await api.getFeeRates()) : skipToken,
        staleTime: QUERIES_STALE_TIME.ACTIVITY,
        refetchInterval: QUERIES_REFETCH_INTERVAL.TRANSACTION
    });
}

export function useMintPriceChartQuery(range: { startDate: number; endDate: number }) {
    const api = useActiveFlameMintApi();

    return useQuery({
        queryKey: flameMintKeys.priceChart(api?.id ?? '', range.startDate, range.endDate).toKey(),
        queryFn: api
            ? () => api.getPriceChart({ start_date: range.startDate, end_date: range.endDate })
            : skipToken,
        staleTime: QUERIES_STALE_TIME.DEFAULT
    });
}

// newest first, so the head is the commitment in force unless it has ended
export function useMintCommitmentsQuery() {
    const api = useActiveFlameMintApi();
    const mintWallet = useActiveMintWallet();
    const canFetch = api !== null && mintWallet !== null;

    return usePersistQuery<MintApiScheduleCommitments, Error, MintScheduleCommitment[]>({
        queryKey: flameMintKeys.commitments(api?.id ?? '', mintWallet?.walletId ?? '').toKey(),
        queryFn: canFetch ? () => api.getCommitments() : skipToken,
        select: data => data.commitments.map(mintScheduleCommitmentFromApi),
        staleTime: QUERIES_STALE_TIME.ACTIVITY,
        refetchInterval: QUERIES_REFETCH_INTERVAL.TRANSACTION,
        schemaKey: 'flameMintCommitments'
    });
}

export function useMintBurnsQuery(commitmentId: string | null) {
    const api = useActiveFlameMintApi();
    const mintWallet = useActiveMintWallet();
    const canFetch = api !== null && mintWallet !== null;

    return useInfiniteQuery({
        queryKey: flameMintKeys
            .burns(api?.id ?? '', mintWallet?.walletId ?? '', commitmentId)
            .toKey(),
        queryFn: canFetch
            ? ({ pageParam }): Promise<MintApiBurnsPage> =>
                  api.getBurns({
                      commitment_id: commitmentId ?? undefined,
                      cursor: pageParam,
                      limit: BURNS_PAGE_SIZE
                  })
            : skipToken,
        initialPageParam: null as string | null,
        getNextPageParam: page => page.next_cursor,
        select: (data): MintBurn[] => data.pages.flatMap(page => page.burns.map(mintBurnFromApi)),
        staleTime: QUERIES_STALE_TIME.ACTIVITY
    });
}
