import { isBtcTransactionPending } from './blockchain-specific/btc';
import type { BtcActivityItem } from './types';

export function isActivityItemPending(item: BtcActivityItem): boolean {
    return isBtcTransactionPending(item.transaction.raw);
}
