import type { MintFeeRates } from '@safely/core';
import {
    BtcAssetAmount,
    FLAME_MINT_BURN_TX_VBYTES,
    flameMintNodeOutput,
    isFlameMintPartialBurn
} from '@safely/core';

import { BLOCKS_PER_DAY, burnPerPeriodOf } from './burn-rate';

const SATS_PER_BTC = 100_000_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MintForecast = {
    days: number;
    endsAt: number;
    expectedFlame: number;
};

function partialBurnSats(remainderSats: number, durationBlocks: number): number {
    if (remainderSats <= 0) return 0;
    const remainder = BtcAssetAmount.fromWeiAmount(BigInt(remainderSats));
    return isFlameMintPartialBurn(remainder, durationBlocks) ? remainderSats : 0;
}

function burnTxFeeSats(feeRates: MintFeeRates): number {
    return Math.ceil(feeRates.burnTxSatVb.toNumber() * FLAME_MINT_BURN_TX_VBYTES);
}

export function networkFeePerDayBtc(feeRates: MintFeeRates, durationBlocks: number): number {
    return (burnTxFeeSats(feeRates) * BLOCKS_PER_DAY) / durationBlocks / SATS_PER_BTC;
}

export function forecastMint(params: {
    reserveBtc: number;
    burnPerDayBtc: number;
    durationBlocks: number;
    priceSats: number | null;
    feeRates: MintFeeRates | null;
    now: number;
}): MintForecast | null {
    const { reserveBtc, burnPerDayBtc, durationBlocks, priceSats, feeRates, now } = params;
    if (burnPerDayBtc <= 0 || !priceSats || !feeRates) return null;

    const reserveSats = Math.round(reserveBtc * SATS_PER_BTC);
    const burnSats = Number(burnPerPeriodOf({ burnPerDayBtc, durationBlocks }).weiAmount);
    const overheadSats =
        Number(flameMintNodeOutput(feeRates.nodeOutputSatVb).weiAmount) + burnTxFeeSats(feeRates);
    const costSats = burnSats + overheadSats;
    const fullBurns = Math.floor(reserveSats / costSats);
    const lastBurnSats = partialBurnSats(
        reserveSats - fullBurns * costSats - overheadSats,
        durationBlocks
    );
    const burns = lastBurnSats > 0 ? fullBurns + 1 : fullBurns;
    const days = (burns * durationBlocks) / BLOCKS_PER_DAY;

    return {
        days: Math.round(days),
        endsAt: now + days * DAY_MS,
        expectedFlame: Math.floor((fullBurns * burnSats + lastBurnSats) / priceSats)
    };
}
