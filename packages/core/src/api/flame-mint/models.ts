import { z } from 'zod';

const Hex32 = z.string().regex(/^[0-9a-f]{64}$/);

const Hex = z.string().regex(/^(?:[0-9a-f]{2})+$/);

const Sats = z.string().regex(/^\d+$/);

const Height = z.number().int().nonnegative();

const TimestampMs = z.number().int().nonnegative();

export const MintCurrentPriceSchema = z.object({
    price_sats_per_flm: z.number().nonnegative().nullable()
});

export const MintPriceChartSchema = z.object({
    prices: z.array(z.tuple([TimestampMs, z.number().nonnegative()]))
});

export const MintNodeAccentSchema = z.enum(['red', 'aquamarine', 'purple', 'orange']);

export const MintNodeSchema = z.object({
    id: z.string().min(1),
    name: z.string(),
    emoji: z.string(),
    accent: MintNodeAccentSchema.catch('orange'),
    active_since: TimestampMs,
    commission_bps: z.number().int().min(0).max(10_000),
    fee_address: z.string().min(1),
    delegation_key: Hex,
    minted_flm: Sats,
    delegators_count: z.number().int().nonnegative()
});

export const MintNodesSchema = z.object({
    nodes: z.array(MintNodeSchema)
});

export const MintPlanSchema = z.object({
    node_id: z.string(),
    flame_address: z.string(),
    burn_per_period_sats: Sats
});

export const MintSignedTxSchema = z.object({
    txid: Hex32,
    raw_tx: Hex
});

export const MintCommitmentTxSchema = MintSignedTxSchema.extend({
    lock_height: Height
});

export const MintScheduleCommitmentRequestSchema = z.object({
    plan: MintPlanSchema,
    reserve_address: z.string(),
    replaces: z.string().nullable(),
    txs: z.array(MintCommitmentTxSchema).min(1)
});

export const MintScheduleCommitmentStatusSchema = z.enum(['awaiting_funding', 'active', 'ended']);

export const MintScheduleCommitmentEndReasonSchema = z.enum([
    'changed',
    'stopped',
    'exhausted',
    'failed'
]);

export const MintTotalsSchema = z.object({
    burns_count: z.number().int().nonnegative(),
    burned_sats: Sats,
    node_fee_sats: Sats,
    minted_flm: Sats
});

export const MintScheduleCommitmentSchema = z.object({
    id: z.string(),
    status: MintScheduleCommitmentStatusSchema,
    plan: MintPlanSchema,
    started_at: TimestampMs,
    ended_at: TimestampMs.nullable(),
    end_reason: MintScheduleCommitmentEndReasonSchema.nullable(),
    next_lock_height: Height.nullable(),
    totals: MintTotalsSchema
});

export const MintScheduleCommitmentsSchema = z.object({
    commitments: z.array(MintScheduleCommitmentSchema)
});

export const MintStopResultSchema = z.object({
    commitment: MintScheduleCommitmentSchema.nullable()
});

export const MintBurnSchema = z.object({
    txid: Hex32,
    commitment_id: z.string(),
    node_id: z.string(),
    timestamp: TimestampMs,
    burned_sats: Sats,
    minted_flm: Sats.nullable(),
    price_sats_per_flm: z.number().nonnegative().nullable()
});

export const MintBurnsPageSchema = z.object({
    burns: z.array(MintBurnSchema),
    next_cursor: z.string().nullable()
});

export const MintApiErrorSchema = z.looseObject({
    error: z.string(),
    code: z.string().optional()
});

export interface GetMintPriceChartParams {
    start_date: number;
    end_date: number;
}

export interface GetMintBurnsParams {
    commitment_id?: string;
    cursor?: string | null;
    limit?: number;
}

export type MintApiCurrentPrice = z.infer<typeof MintCurrentPriceSchema>;
export type MintApiPriceChart = z.infer<typeof MintPriceChartSchema>;
export type MintApiNodeAccent = z.infer<typeof MintNodeAccentSchema>;
export type MintApiNode = z.infer<typeof MintNodeSchema>;
export type MintApiNodes = z.infer<typeof MintNodesSchema>;
export type MintApiPlan = z.infer<typeof MintPlanSchema>;
export type MintApiSignedTx = z.infer<typeof MintSignedTxSchema>;
export type MintApiCommitmentTx = z.infer<typeof MintCommitmentTxSchema>;
export type MintApiScheduleCommitmentRequest = z.infer<typeof MintScheduleCommitmentRequestSchema>;
export type MintApiScheduleCommitmentStatus = z.infer<typeof MintScheduleCommitmentStatusSchema>;
export type MintApiScheduleCommitmentEndReason = z.infer<
    typeof MintScheduleCommitmentEndReasonSchema
>;
export type MintApiTotals = z.infer<typeof MintTotalsSchema>;
export type MintApiScheduleCommitment = z.infer<typeof MintScheduleCommitmentSchema>;
export type MintApiScheduleCommitments = z.infer<typeof MintScheduleCommitmentsSchema>;
export type MintApiStopResult = z.infer<typeof MintStopResultSchema>;
export type MintApiBurn = z.infer<typeof MintBurnSchema>;
export type MintApiBurnsPage = z.infer<typeof MintBurnsPageSchema>;
