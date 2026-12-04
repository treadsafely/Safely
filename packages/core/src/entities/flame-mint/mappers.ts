import { hex } from '@safely/sync/buffer';

import type {
    MintApiBurn,
    MintApiCurrentPrice,
    MintApiNode,
    MintApiPlan,
    MintApiScheduleCommitment,
    MintApiScheduleCommitmentRequest,
    MintApiTotals
} from '../../api/flame-mint';
import { BtcAssetAmount, FlameAssetAmount } from '../asset';
import type {
    MintBurn,
    MintCurrentPrice,
    MintNode,
    MintPlan,
    MintScheduleCommitment,
    MintTotals,
    SignedMintScheduleCommitment
} from './types';

export function mintCurrentPriceFromApi(price: MintApiCurrentPrice): MintCurrentPrice {
    return { satsPerFlame: price.price_sats_per_flm };
}

export function mintNodeFromApi(node: MintApiNode): MintNode {
    return {
        id: node.id,
        name: node.name,
        emoji: node.emoji,
        accent: node.accent,
        activeSince: node.active_since,
        commissionBps: node.commission_bps,
        feeAddress: node.fee_address,
        delegationKey: hex(node.delegation_key),
        minted: FlameAssetAmount.fromWeiAmount(node.minted_flm),
        delegatorsCount: node.delegators_count
    };
}

function mintPlanFromApi(plan: MintApiPlan): MintPlan {
    return {
        nodeId: plan.node_id,
        flameAddress: plan.flame_address,
        burnPerPeriod: BtcAssetAmount.fromWeiAmount(plan.burn_per_period_sats)
    };
}

function mintPlanToApi(plan: MintPlan): MintApiPlan {
    return {
        node_id: plan.nodeId,
        flame_address: plan.flameAddress,
        burn_per_period_sats: plan.burnPerPeriod.weiAmount.toString()
    };
}

function mintTotalsFromApi(totals: MintApiTotals): MintTotals {
    return {
        burnsCount: totals.burns_count,
        burned: BtcAssetAmount.fromWeiAmount(totals.burned_sats),
        nodeFee: BtcAssetAmount.fromWeiAmount(totals.node_fee_sats),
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
        nodeId: burn.node_id,
        timestamp: burn.timestamp,
        burned: BtcAssetAmount.fromWeiAmount(burn.burned_sats),
        minted: burn.minted_flm === null ? null : FlameAssetAmount.fromWeiAmount(burn.minted_flm),
        satsPerFlame: burn.price_sats_per_flm
    };
}
