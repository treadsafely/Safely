import { BtcTxChainInsufficientFundsError, FlameMintInsufficientFundsError } from '@safely/core';
import { MintRejectedError, MintUnavailableError, MintUnconfirmedError } from '@safely/ux';

export function resolveMintErrorKey(error: unknown): string {
    if (
        error instanceof FlameMintInsufficientFundsError ||
        error instanceof BtcTxChainInsufficientFundsError
    ) {
        return 'mint.errors.insufficientFunds';
    }
    if (error instanceof MintUnconfirmedError) {
        return 'mint.errors.unconfirmed';
    }
    if (error instanceof MintRejectedError) {
        return 'mint.errors.rejected';
    }
    if (error instanceof MintUnavailableError) {
        return 'mint.errors.unavailable';
    }
    return 'common.errors.unknown';
}
