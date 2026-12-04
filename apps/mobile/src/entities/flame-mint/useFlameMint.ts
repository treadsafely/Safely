import { useMemo, useSyncExternalStore } from 'react';

import { summarizeMintHistory } from './mint-forecast';
import { mintMockStore } from './mint-mock-store';
import { MOCK_CURRENT_PRICE_SATS, MOCK_MINT_NODES, MOCK_RESERVE_BTC } from './mock-data';
import type { MintHistoryEntry, MintNode, MintPlan, MintSetup, MintState } from './types';

type FlameMint = MintState & {
    history: MintHistoryEntry[];
    setups: MintSetup[];
    nodes: MintNode[];
    start: (plan: MintPlan) => void;
    stop: () => void;
};

export function useFlameMint(): FlameMint {
    const snapshot = useSyncExternalStore(mintMockStore.subscribe, mintMockStore.getSnapshot);

    return useMemo(
        () => ({
            status: snapshot.status,
            plan: snapshot.plan,
            history: snapshot.history,
            setups: snapshot.setups,
            stats: summarizeMintHistory(snapshot.history),
            reserveBtc: MOCK_RESERVE_BTC,
            currentPriceSats: MOCK_CURRENT_PRICE_SATS,
            nodes: MOCK_MINT_NODES,
            start: mintMockStore.start,
            stop: mintMockStore.stop
        }),
        [snapshot]
    );
}
