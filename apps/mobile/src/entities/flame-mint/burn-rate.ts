import type { MintPlan as CoreMintPlan } from '@safely/core';
import { BTC_ASSET, BtcAssetAmount, toBig } from '@safely/core';

import type { MintPlan } from './types';

export const BLOCKS_PER_DAY = 144;

export function burnPerDayOf(plan: Pick<CoreMintPlan, 'burnPerPeriod' | 'durationBlocks'>): number {
    return plan.burnPerPeriod.relativeAmount
        .times(BLOCKS_PER_DAY)
        .div(plan.durationBlocks)
        .toNumber();
}

export function burnPerPeriodOf(
    plan: Pick<MintPlan, 'burnPerDayBtc' | 'durationBlocks'>
): BtcAssetAmount {
    return BtcAssetAmount.fromRelativeAmount(
        toBig(plan.burnPerDayBtc)
            .times(plan.durationBlocks)
            .div(BLOCKS_PER_DAY)
            .round(BTC_ASSET.decimals, 0)
    );
}
