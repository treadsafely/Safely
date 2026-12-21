import type {
    MintApiBurn,
    MintApiCurrentPrice,
    MintApiFeeRates,
    MintApiPlan,
    MintApiScheduleCommitment,
    MintApiScheduleCommitmentRequest,
    MintApiTotals
} from '../../api/flame-mint';
import { BtcAssetAmount, FlameAssetAmount } from '../asset';
import type {
    MintBurn,
    MintCurrentPrice,
    MintFeeRates,
    MintPlan,
    MintScheduleCommitment,
    MintTotals,
    SignedMintScheduleCommitment
} from './types';
import { toBig } from '../../utils/number';

export function mintCurrentPriceFromApi(price: MintApiCurrentPrice): MintCurrentPrice {
    return { satsPerFlame: price.price_sats_per_flm };
}

export function mintFeeRatesFromApi(rates: MintApiFeeRates): MintFeeRates {
    return {
        burnTxSatVb: toBig(rates.burn_tx_sat_vb),
        nodeOutputSatVb: toBig(rates.node_output_sat_vb)
    };
}

function mintPlanFromApi(plan: MintApiPlan): MintPlan {
    return {
        nodeBtcAddress: plan.node_btc_address,
        flameAddress: plan.flame_address,
        burnPerPeriod: BtcAssetAmount.fromWeiAmount(plan.burn_per_period_sats),
        durationBlocks: plan.burn_duration_blocks
    };
}

function mintPlanToApi(plan: MintPlan): MintApiPlan {
    return {
        node_btc_address: plan.nodeBtcAddress,
        flame_address: plan.flameAddress,
        burn_per_period_sats: plan.burnPerPeriod.weiAmount.toString(),
        burn_duration_blocks: plan.durationBlocks
    };
}

function mintTotalsFromApi(totals: MintApiTotals): MintTotals {
    return {
        burnsCount: totals.burns_count,
        burned: BtcAssetAmount.fromWeiAmount(totals.burned_sats),
        minted: FlameAssetAmount.fromWeiAmount(totals.minted_flm)
    };
}

export function mintScheduleCommitmentFromApi(
    commitment: MintApiScheduleCommitment
): MintScheduleCommitment {
    return {
        id: commitment.id,
        status: commitment.status,
        plan: mintPlanFromApi(commitment.plan),
        startedAt: commitment.started_at,
        endedAt: commitment.ended_at,
        endReason: commitment.end_reason,
        nextLockHeight: commitment.next_lock_height,
        totals: mintTotalsFromApi(commitment.totals)
    };
}

export function signedMintScheduleCommitmentToApi(
    commitment: SignedMintScheduleCommitment
): MintApiScheduleCommitmentRequest {
    return {
        plan: mintPlanToApi(commitment.plan),
        reserve_address: commitment.reserveAddress,
        replaces: commitment.replaces,
        txs: commitment.txs.map(tx => ({
            txid: tx.txid,
            raw_tx: tx.rawTx,
            lock_height: tx.lockHeight
        }))
    };
}

export function mintBurnFromApi(burn: MintApiBurn): MintBurn {
    return {
        txid: burn.txid,
        commitmentId: burn.commitment_id,
        nodeBtcAddress: burn.node_btc_address,
        timestamp: burn.timestamp,
        burned: BtcAssetAmount.fromWeiAmount(burn.burned_sats),
        minted: burn.minted_flm === null ? null : FlameAssetAmount.fromWeiAmount(burn.minted_flm),
        satsPerFlame: burn.price_sats_per_flm
    };
}
