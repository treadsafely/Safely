import { describe, expect, it } from 'vitest';

import { BtcAssetAmount } from '@safely/core';

import { burnPerDayOf, burnPerPeriodOf } from '../src/entities/flame-mint/burn-rate';

describe('burn rate', () => {
    it.each([
        { durationBlocks: 144, sats: 5_000n },
        { durationBlocks: 1_008, sats: 35_000n }
    ])(
        'converts a day to a burn of $durationBlocks blocks and back',
        ({ durationBlocks, sats }) => {
            const burnPerPeriod = burnPerPeriodOf({ burnPerDayBtc: 0.00005, durationBlocks });

            expect(burnPerPeriod.weiAmount).toBe(sats);
            expect(
                burnPerDayOf({ burnPerPeriod: BtcAssetAmount.fromWeiAmount(sats), durationBlocks })
            ).toBe(0.00005);
        }
    );
});
