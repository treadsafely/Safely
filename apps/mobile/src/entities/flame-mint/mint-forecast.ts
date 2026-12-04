import type { MintHistoryEntry, MintSetup, MintSetupSummary, MintStats } from './types';

const SATS_PER_BTC = 100_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MintForecast = {
    days: number;
    endsAt: number;
    expectedFlame: number;
};

export function forecastMint(params: {
    reserveBtc: number;
    burnPerDayBtc: number;
    priceSats: number;
    commissionPercent: number;
    now: number;
}): MintForecast | null {
    const { reserveBtc, burnPerDayBtc, priceSats, commissionPercent, now } = params;
    if (burnPerDayBtc <= 0 || priceSats <= 0) return null;

    const days = Math.floor(reserveBtc / burnPerDayBtc);
    const burnedSats = Math.min(reserveBtc, days * burnPerDayBtc) * SATS_PER_BTC;

    return {
        days,
        endsAt: now + days * DAY_MS,
        expectedFlame: Math.floor((burnedSats * (1 - commissionPercent / 100)) / priceSats)
    };
}

export function summarizeMintHistory(history: MintHistoryEntry[]): MintStats {
    const mintedFlame = history.reduce((sum, entry) => sum + entry.mintedFlame, 0);
    const burnedBtc = history.reduce((sum, entry) => sum + entry.burnedBtc, 0);

    return {
        mintedFlame,
        burnedBtc,
        averagePriceSats: mintedFlame > 0 ? (burnedBtc * SATS_PER_BTC) / mintedFlame : null
    };
}

export function summarizeMintSetup(
    setup: MintSetup,
    history: MintHistoryEntry[],
    commissionPercent: number
): MintSetupSummary {
    const burns = history.filter(entry => entry.setupId === setup.id);
    const stats = summarizeMintHistory(burns);

    return {
        ...stats,
        burnCount: burns.length,
        nodeFeeBtc: (stats.burnedBtc * commissionPercent) / 100
    };
}
