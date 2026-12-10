import type { MintNode } from '@safely/core';

const SATS_PER_BTC = 100_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function mintNodeCommissionPercent(node: MintNode | undefined): number {
    return node ? node.commissionBps / 100 : 0;
}

export type MintForecast = {
    days: number;
    endsAt: number;
    expectedFlame: number;
};

export function forecastMint(params: {
    reserveBtc: number;
    burnPerDayBtc: number;
    priceSats: number | null;
    commissionPercent: number;
    now: number;
}): MintForecast | null {
    const { reserveBtc, burnPerDayBtc, priceSats, commissionPercent, now } = params;
    if (burnPerDayBtc <= 0 || !priceSats) return null;

    const days = Math.floor(reserveBtc / burnPerDayBtc);
    const burnedSats = Math.min(reserveBtc, days * burnPerDayBtc) * SATS_PER_BTC;

    return {
        days,
        endsAt: now + days * DAY_MS,
        expectedFlame: Math.floor((burnedSats * (1 - commissionPercent / 100)) / priceSats)
    };
}
