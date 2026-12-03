import type { QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';

import { BTC_ASSET } from '@safely/core';

import { fetchBtcActivity } from './api';
import { btcActivityKeys } from './keys';
import { prependBroadcastedTx } from './merge';
import type {
    BtcHistoryData,
    BtcHistoryPage,
    IBtcHistoryFilters,
    IBtcHistoryOptions
} from './types';
import { QUERIES_STALE_TIME, useBtcApi, useInfinitePersistQuery } from '../../shared';
import { useActivePortfolioRate } from '../asset';
import { useLastBroadcastedBtcTx } from '../btc-blockchain';
import { useActiveFiat } from '../fiat/useActiveFiat';
import { useActiveBtcWallet } from '../portfolio';

export function useBtcHistory<TData = BtcHistoryData>(
    filters: IBtcHistoryFilters = {},
    options?: IBtcHistoryOptions<TData>
) {
    const btcWallet = useActiveBtcWallet();
    const btcApi = useBtcApi(btcWallet.network);
    const fiat = useActiveFiat();

    const broadcastedTx = useLastBroadcastedBtcTx();
    const { data: rate } = useActivePortfolioRate(BTC_ASSET);
    const broadcastedTxRate = broadcastedTx ? (rate ?? null) : null;

    return useInfinitePersistQuery<BtcHistoryPage, unknown, TData, QueryKey, number>({
        queryKey: btcActivityKeys.all(btcWallet.id.toString(), fiat.id.toString(), filters).toKey(),
        staleTime: QUERIES_STALE_TIME.ACTIVITY,
        queryFn: ({ pageParam }) => fetchBtcActivity(btcApi, btcWallet, fiat, pageParam, filters),
        getNextPageParam: lastPage => lastPage.nextPage ?? undefined,
        initialPageParam: 1,
        schemaKey: 'infiniteActivityData',
        select: useCallback(
            (data: BtcHistoryData) => {
                const patched = prependBroadcastedTx(
                    data,
                    broadcastedTx?.toActivityItem(btcWallet.address, broadcastedTxRate) ?? null,
                    filters
                );

                return options?.select ? options.select(patched) : (patched as TData);
            },
            [
                broadcastedTx,
                broadcastedTxRate,
                options?.select,
                filters.isInitiator,
                btcWallet.address
            ]
        )
    });
}
