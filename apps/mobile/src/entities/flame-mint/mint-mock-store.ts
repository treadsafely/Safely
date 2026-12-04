import { buildMockMintBurns, buildMockPastMintSetups } from './mock-data';
import type {
    MintHistoryEntry,
    MintPlan,
    MintSetup,
    MintSetupEndReason,
    MintStatus
} from './types';

type MintMockSnapshot = {
    status: MintStatus;
    plan: MintPlan | null;
    setups: MintSetup[];
    history: MintHistoryEntry[];
};

let snapshot: MintMockSnapshot = { status: 'none', plan: null, setups: [], history: [] };
const listeners = new Set<() => void>();

function emit(next: MintMockSnapshot) {
    snapshot = next;
    listeners.forEach(listener => listener());
}

function seedPastSetups(now: number): Pick<MintMockSnapshot, 'setups' | 'history'> {
    const setups = buildMockPastMintSetups(now);
    const history = setups.flatMap(setup => buildMockMintBurns(setup, setup.endedAt ?? now));
    return { setups, history };
}

function closeActiveSetup(setups: MintSetup[], reason: MintSetupEndReason, now: number) {
    return setups.map(setup =>
        setup.endedAt === null ? { ...setup, endedAt: now, endReason: reason } : setup
    );
}

export const mintMockStore = {
    subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
    },
    getSnapshot: (): MintMockSnapshot => {
        return snapshot;
    },
    start: (plan: MintPlan) => {
        const now = Date.now();
        const seeded = snapshot.setups.length > 0 ? snapshot : seedPastSetups(now);
        const closed = closeActiveSetup(seeded.setups, 'changed', now);
        const index = Math.max(0, ...closed.map(setup => setup.index)) + 1;
        const setup: MintSetup = {
            id: `setup-${index}`,
            index,
            plan,
            startedAt: now,
            endedAt: null,
            endReason: null
        };
        emit({ status: 'active', plan, setups: [setup, ...closed], history: seeded.history });
    },
    stop: () => {
        emit({
            ...snapshot,
            status: 'stopped',
            setups: closeActiveSetup(snapshot.setups, 'stopped', Date.now())
        });
    }
};
