import { BtcAssetAmount, FLAME_ASSET, FlameAssetAmount } from '../asset';
import type { BtcAsset, CryptoAssetAmount, FlameAsset } from '../asset';
import type { MintScheduleCommitment, MintStats } from './types';

export function averageSatsPerFlame(
    burned: CryptoAssetAmount<BtcAsset>,
    minted: CryptoAssetAmount<FlameAsset>
): number | null {
    if (minted.weiAmount === 0n) {
        return null;
    }
    return (
        Number(burned.weiAmount * 10n ** BigInt(FLAME_ASSET.decimals)) / Number(minted.weiAmount)
    );
}

export function summarizeMintCommitments(commitments: MintScheduleCommitment[]): MintStats {
    const minted = commitments.reduce<CryptoAssetAmount<FlameAsset>>(
        (sum, commitment) => sum.add(commitment.totals.minted),
        FlameAssetAmount.fromWeiAmount(0n)
    );
    const burned = commitments.reduce<CryptoAssetAmount<BtcAsset>>(
        (sum, commitment) => sum.add(commitment.totals.burned),
        BtcAssetAmount.fromWeiAmount(0n)
    );

    return { minted, burned, averageSatsPerFlame: averageSatsPerFlame(burned, minted) };
}
