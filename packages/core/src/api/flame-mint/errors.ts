import { MintApiErrorSchema } from './models';
import { ApiError } from '../../utils/fetch';

export const FLAME_MINT_API_ERROR_CODE = {
    CHAIN_INVALID: 'chain_invalid',
    NODE_UNAVAILABLE: 'node_unavailable',
    NETWORK_NOT_LIVE: 'network_not_live',
    COMMITMENT_CONFLICT: 'commitment_conflict',
    COMMITMENT_NOT_FOUND: 'commitment_not_found'
} as const;

export class FlameMintApiError extends ApiError {
    public override readonly name = 'FlameMintApiError';

    public readonly code: string | null;

    constructor(message: string, status: number, payload?: unknown) {
        super(message, status, payload);
        const parsed = MintApiErrorSchema.safeParse(payload);
        this.code = parsed.success ? (parsed.data.code ?? null) : null;
    }

    public get isNotFound(): boolean {
        return this.status === 404;
    }

    // a definitive answer: the server saw the request and refused it, so retrying the same body is pointless
    public get isRejection(): boolean {
        return (
            this.status >= 400 && this.status < 500 && this.status !== 408 && this.status !== 429
        );
    }
}
