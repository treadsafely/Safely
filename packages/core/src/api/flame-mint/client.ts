import type { Logger } from '@safely/sync';

import { FlameMintApiError } from './errors';
import type {
    GetMintBurnsParams,
    GetMintPriceChartParams,
    MintApiBurnsPage,
    MintApiCurrentPrice,
    MintApiFeeRates,
    MintApiPriceChart,
    MintApiScheduleCommitment,
    MintApiScheduleCommitmentRequest,
    MintApiScheduleCommitments,
    MintApiStopResult
} from './models';
import {
    MintBurnsPageSchema,
    MintCurrentPriceSchema,
    MintFeeRatesSchema,
    MintPriceChartSchema,
    MintScheduleCommitmentSchema,
    MintScheduleCommitmentsSchema,
    MintStopResultSchema
} from './models';
import type { RequestSigner } from '../../utils/fetch';
import { ApiClient } from '../../utils/fetch';
import type { IIdentifiable } from '../../utils/types';

const SIGNED = { sign: true } as const;

export class FlameMintApi extends ApiClient implements IIdentifiable {
    protected readonly timeoutMs = 15_000;

    protected readonly errorConstructor = FlameMintApiError;

    public readonly id: string;

    constructor(options: { baseUrl: string; logger?: Logger; signer: RequestSigner }) {
        const baseUrl = options.baseUrl.replace(/\/$/, '');
        super('FlameMintApi', baseUrl, {}, options.logger, options.signer);

        this.id = `${this.apiName}:${baseUrl}`;
    }

    public getCurrentPrice(): Promise<MintApiCurrentPrice> {
        return this.getJson('/v1/mint/price/current', MintCurrentPriceSchema);
    }

    public getFeeRates(): Promise<MintApiFeeRates> {
        return this.getJson('/v1/mint/fee-rates', MintFeeRatesSchema);
    }

    public getPriceChart(params: GetMintPriceChartParams): Promise<MintApiPriceChart> {
        return this.getJson('/v1/mint/price/chart', MintPriceChartSchema, params);
    }

    public submitCommitment(
        commitmentId: string,
        request: MintApiScheduleCommitmentRequest
    ): Promise<MintApiScheduleCommitment> {
        return this.putJson(
            this.commitmentPath(commitmentId),
            request,
            MintScheduleCommitmentSchema,
            SIGNED
        );
    }

    public stopCommitment(commitmentId: string): Promise<MintApiStopResult> {
        return this.deleteJson(this.commitmentPath(commitmentId), MintStopResultSchema, SIGNED);
    }

    public getCommitments(): Promise<MintApiScheduleCommitments> {
        return this.getJson(
            '/v1/mint/commitments',
            MintScheduleCommitmentsSchema,
            undefined,
            SIGNED
        );
    }

    public getBurns(params: GetMintBurnsParams): Promise<MintApiBurnsPage> {
        return this.getJson('/v1/mint/burns', MintBurnsPageSchema, params, SIGNED);
    }

    private commitmentPath(commitmentId: string): string {
        return `/v1/mint/commitments/${encodeURIComponent(commitmentId)}`;
    }
}
