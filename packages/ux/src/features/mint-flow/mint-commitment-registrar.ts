import type { BtcApi, FlameMintApi, MintApiScheduleCommitmentRequest } from '@safely/core';
import { asyncRetry, FlameMintApiError } from '@safely/core';
import type { Logger } from '@safely/sync';

import { MintRejectedError, MintUnconfirmedError } from './errors';

const SERVER_ATTEMPTS = 3;
const SERVER_RETRY_DELAY_MS = 1000;

// a 401 is about the request (clock skew, nonce), so the same body can still pass later
function isFinalRefusal(error: unknown): error is FlameMintApiError {
    return error instanceof FlameMintApiError && error.isRejection && error.status !== 401;
}

// the server applied the request, only its answer does not match our schema
function isAcceptedWithBadAnswer(error: unknown): boolean {
    return error instanceof FlameMintApiError && error.status >= 200 && error.status < 300;
}

export async function sendMintCancellation(
    btcApi: Pick<BtcApi, 'sendTransaction' | 'getTransaction'>,
    tx: { txid: string; rawTx: string }
): Promise<void> {
    try {
        await btcApi.sendTransaction(tx.rawTx);
    } catch (error) {
        // a lost answer looks like a failed send, only the lookup tells them apart
        await btcApi.getTransaction(tx.txid).catch(() => {
            throw error;
        });
    }
}

export class MintCommitmentRegistrar {
    constructor(
        private readonly api: Pick<FlameMintApi, 'submitCommitment' | 'stopCommitment'>,
        private readonly logger: Logger,
        private readonly retryDelayMs = SERVER_RETRY_DELAY_MS
    ) {}

    public async submit(id: string, request: MintApiScheduleCommitmentRequest): Promise<void> {
        try {
            await this.call(() => this.api.submitCommitment(id, request));
        } catch (error) {
            if (isFinalRefusal(error)) {
                throw new MintRejectedError(error.code, error.message);
            }
            this.logger.warn('submit_unconfirmed', error);
            throw new MintUnconfirmedError(`commitment ${id} was not confirmed`);
        }
    }

    public async stop(id: string): Promise<boolean> {
        try {
            await this.call(() => this.api.stopCommitment(id));
            return true;
        } catch (error) {
            if (error instanceof FlameMintApiError && error.isNotFound) {
                return true;
            }
            this.logger.warn('stop_unconfirmed', error);
            return false;
        }
    }

    private async call(request: () => Promise<unknown>): Promise<void> {
        const attempt = asyncRetry(request, {
            maxAttempts: SERVER_ATTEMPTS,
            baseWait: this.retryDelayMs,
            shouldRetry: error => !isFinalRefusal(error) && !isAcceptedWithBadAnswer(error)
        });
        try {
            await attempt();
        } catch (error) {
            if (!isAcceptedWithBadAnswer(error)) {
                throw error;
            }
        }
    }
}
