import type { SecretStoreErrorCode } from '../../shared/ipc';

export class SecretStoreError extends Error {
    constructor(
        public readonly code: SecretStoreErrorCode,
        options?: ErrorOptions
    ) {
        super(code, options);

        this.name = 'SecretStoreError';
    }
}
