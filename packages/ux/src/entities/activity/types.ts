import type { InfiniteData } from '@tanstack/react-query';

import type {
    BtcApiTx,
    BtcAsset,
    DateGroupMeta,
    DatedGroup,
    FiatAsset,
    PendingGroupMeta,
    Rate,
    TransactionFeeCrypto
} from '@safely/core';
import type { CryptoAssetAmount } from '@safely/core';

export interface IBtcHistoryFilters {
    isInitiator?: boolean;
}

export interface BtcActivityItem {
    type: 'transaction';
    timestamp: number;
    key: string;
    transaction: {
        isInitiator: boolean;
        fromAddress: string;
        toAddress: string;
        value: CryptoAssetAmount;
        fee: TransactionFeeCrypto<BtcAsset> | undefined;
        rate: Rate<BtcAsset, FiatAsset> | null;
        raw: BtcApiTx;
    };
}

export type BtcHistoryItemsDatedGroup = DatedGroup<
    BtcActivityItem,
    DateGroupMeta | PendingGroupMeta
>;

export interface BtcHistoryPage {
    items: BtcActivityItem[];
    nextPage: number | null;
}

export type BtcHistoryData = InfiniteData<BtcHistoryPage, number>;

export interface IBtcHistoryOptions<TData> {
    select?: (data: BtcHistoryData) => TData;
}
