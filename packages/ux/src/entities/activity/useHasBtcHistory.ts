import { useCallback } from 'react';

import type { BtcHistoryData } from './types';
import { useBtcHistory } from './useBtcHistory';

export function useHasBtcHistory() {
    return useBtcHistory(
        {},
        {
            select: useCallback((data: BtcHistoryData) => {
                return !!data?.pages?.some(p => p.items.length);
            }, [])
        }
    );
}
