import type {
    BtcAsset,
    CryptoAssetAmount,
    FlameAsset,
    MintBurn,
    MintScheduleCommitment,
    MintStats as CoreMintStats
} from '@safely/core';
import { averageSatsPerFlame } from '@safely/core';

import { burnPerDayOf } from './burn-rate';
import type { MintHistoryEntry, MintSetup, MintStats } from './types';

export function amountToNumber(amount: CryptoAssetAmount<BtcAsset | FlameAsset>): number {
    return amount.relativeAmount.toNumber();
}

export function toMintStats(stats: CoreMintStats): MintStats {
    return {
        mintedFlame: amountToNumber(stats.minted),
        burnedBtc: amountToNumber(stats.burned),
        averagePriceSats: stats.averageSatsPerFlame
    };
}

// commitments come newest first, and a setup is numbered from the oldest
export function toMintSetups(commitments: MintScheduleCommitment[]): MintSetup[] {
    return commitments.map((commitment, position) => ({
        id: commitment.id,
        index: commitments.length - position,
        status: commitment.status,
        plan: {
            burnPerDayBtc: burnPerDayOf(commitment.plan),
            durationBlocks: commitment.plan.durationBlocks,
            nodeBtcAddress: commitment.plan.nodeBtcAddress
        },
        startedAt: commitment.startedAt,
        endedAt: commitment.endedAt,
        endReason: commitment.endReason,
        summary: {
            ...toMintStats({
                minted: commitment.totals.minted,
                burned: commitment.totals.burned,
                averageSatsPerFlame: averageSatsPerFlame(
                    commitment.totals.burned,
                    commitment.totals.minted
                )
            }),
            burnCount: commitment.totals.burnsCount
        }
    }));
}

export function toMintHistoryEntry(burn: MintBurn): MintHistoryEntry {
    return {
        id: burn.txid,
        setupId: burn.commitmentId,
        timestamp: burn.timestamp,
        burnedBtc: amountToNumber(burn.burned),
        mintedFlame: burn.minted === null ? null : amountToNumber(burn.minted),
        priceSats: burn.satsPerFlame,
        nodeBtcAddress: burn.nodeBtcAddress
    };
}
