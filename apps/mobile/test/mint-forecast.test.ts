import { describe, expect, it } from 'vitest';

import { toBig } from '@safely/core';

import { forecastMint } from '../src/entities/flame-mint/mint-forecast';

// per burn: 218 vB * 10 + 68 vB * 20 = 3540 sat on top of the burn itself
const feeRates = { burnTxSatVb: toBig(10), nodeOutputSatVb: toBig(20) };
const params = { burnPerDayBtc: 0.001, durationBlocks: 144, priceSats: 100, feeRates, now: 0 };

describe('forecastMint', () => {
    it('counts the network fee and the node output of every burn', () => {
        const forecast = forecastMint({ ...params, reserveBtc: 0.0020708 });

        expect(forecast).toMatchObject({ days: 2, expectedFlame: 2000 });
    });

    it('counts a partial last day by what it burns', () => {
        const forecast = forecastMint({ ...params, reserveBtc: 0.0015708 });

        expect(forecast).toMatchObject({ days: 2, expectedFlame: 1500 });
    });

    it('counts burns that last longer than a day', () => {
        // a burn of 0.002 for two days costs 203 540 sat
        const forecast = forecastMint({ ...params, durationBlocks: 288, reserveBtc: 0.0040708 });

        expect(forecast).toMatchObject({ days: 4, expectedFlame: 4000 });
    });

    it('gives nothing until the rates are known', () => {
        expect(forecastMint({ ...params, reserveBtc: 1, feeRates: null })).toBeNull();
    });
});
