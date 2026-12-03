export class FlameMintBurnFormatUnspecifiedError extends Error {
    public override readonly name = 'FlameMintBurnFormatUnspecifiedError';
}

export class FlameMintInvalidPlanError extends Error {
    public override readonly name = 'FlameMintInvalidPlanError';
}

export class FlameMintUnsupportedWalletError extends Error {
    public override readonly name = 'FlameMintUnsupportedWalletError';
}

export class FlameMintNothingToRefundError extends Error {
    public override readonly name = 'FlameMintNothingToRefundError';
}

export class FlameMintUnexpectedReserveError extends Error {
    public override readonly name = 'FlameMintUnexpectedReserveError';
}
