export class MintUnavailableError extends Error {
    public override readonly name = 'MintUnavailableError';
}

export class MintRejectedError extends Error {
    public override readonly name = 'MintRejectedError';

    constructor(
        public readonly code: string | null,
        message: string
    ) {
        super(message);
    }
}
