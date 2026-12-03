import type { BtcActivityItem, BtcHistoryData, IBtcHistoryFilters } from './types';

export function prependBroadcastedTx(
    data: BtcHistoryData,
    item: BtcActivityItem | null,
    filters: IBtcHistoryFilters
): BtcHistoryData {
    if (!item) {
        return data;
    }

    const alreadyInHistory = data.pages.some(page =>
        page.items.some(i => i.transaction.raw.txid === item.transaction.raw.txid)
    );
    if (alreadyInHistory) {
        return data;
    }

    if (filters.isInitiator !== undefined && item.transaction.isInitiator !== filters.isInitiator) {
        return data;
    }

    const firstPage = data.pages[0] ?? { items: [], nextPage: null };

    return {
        ...data,
        pages: [{ ...firstPage, items: [item, ...firstPage.items] }, ...data.pages.slice(1)]
    };
}
