import type { MintHistoryEntry, MintSetup } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export const MOCK_RESERVE_BTC = 0.0842;

export const MOCK_CURRENT_PRICE_SATS = 118.4;

const MOCK_PAST_NODE_ADDRESS = 'mock-node';

function seededRandom(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
        return state / 2_147_483_648;
    };
}

const PRICE_POINTS = 120;

export function buildMockMintPrices(startDate: number, now: number): [number, number][] {
    const random = seededRandom(Math.floor(startDate / DAY_MS));
    const step = (now - startDate) / (PRICE_POINTS - 1);
    const points: [number, number][] = [];
    let price = MOCK_CURRENT_PRICE_SATS;

    for (let index = PRICE_POINTS - 1; index >= 0; index--) {
        points.unshift([startDate + step * index, Number(price.toFixed(2))]);
        price = Math.max(20, price * (1 - (random() - 0.47) * 0.04));
    }

    return points;
}

export function buildMockMintBurns(setup: MintSetup, until: number): MintHistoryEntry[] {
    const random = seededRandom(setup.index * 31 + 7);
    const entries: MintHistoryEntry[] = [];
    for (let day = 1; setup.startedAt + day * DAY_MS < until; day++) {
        const priceSats = MOCK_CURRENT_PRICE_SATS * (0.9 + random() * 0.2);
        entries.push({
            id: `${setup.id}-${day}`,
            setupId: setup.id,
            timestamp: setup.startedAt + day * DAY_MS + random() * 3_600_000,
            burnedBtc: setup.plan.burnPerDayBtc,
            mintedFlame: Math.round((setup.plan.burnPerDayBtc * 1e8) / priceSats),
            priceSats: Number(priceSats.toFixed(2)),
            nodeBtcAddress: setup.plan.nodeBtcAddress
        });
    }
    return entries.reverse();
}

export function buildMockPastMintSetups(now: number): MintSetup[] {
    const first: MintSetup = {
        id: 'setup-1',
        index: 1,
        plan: {
            burnPerDayBtc: 0.0008,
            durationBlocks: 144,
            nodeBtcAddress: MOCK_PAST_NODE_ADDRESS
        },
        startedAt: now - 45 * DAY_MS,
        endedAt: now - 33 * DAY_MS,
        endReason: 'changed'
    };
    const second: MintSetup = {
        id: 'setup-2',
        index: 2,
        plan: { burnPerDayBtc: 0.001, durationBlocks: 144, nodeBtcAddress: MOCK_PAST_NODE_ADDRESS },
        startedAt: now - 33 * DAY_MS,
        endedAt: now - 15 * DAY_MS,
        endReason: 'stopped'
    };
    return [second, first];
}

export const MINT_LEARN_MORE_URL = 'https://runflame.org';
