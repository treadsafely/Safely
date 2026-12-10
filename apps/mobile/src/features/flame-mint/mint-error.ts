import {
    BtcTxChainInsufficientFundsError,
    FlameMintBurnFormatUnspecifiedError,
    FlameMintInsufficientFundsError
} from '@safely/core';
import { MintRejectedError, MintUnavailableError } from '@safely/ux';

export function resolveMintErrorKey(error: unknown): string {
    if (
        error instanceof FlameMintInsufficientFundsError ||
        error instanceof BtcTxChainInsufficientFundsError
    ) {
        return 'mint.errors.insufficientFunds';
    }
    if (error instanceof MintRejectedError) {
        return 'mint.errors.rejected';
    }
    if (
        error instanceof MintUnavailableError ||
        error instanceof FlameMintBurnFormatUnspecifiedError
    ) {
        return 'mint.errors.unavailable';
    }
    return 'common.errors.unknown';
}
