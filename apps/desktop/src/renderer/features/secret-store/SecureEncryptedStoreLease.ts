import type { IEnumerableStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import { SecurityCheckCancelledError } from '@safely/ux';

import type { DesktopSecretStoreBridge } from '../../../shared/bridge';
import type { EncryptedOpenFailure } from '../../../shared/ipc';

export type SecureAccess = 'notRequired' | 'opened' | 'absent';

export type SecureEncryptedStoreLoss = Extract<EncryptedOpenFailure, 'lost' | 'mismatch'>;

// who holds the `secureEncrypted` scope open in main: the last one out locks it — see .claude/rules/desktop-secret-store-windows.md
export class SecureEncryptedStoreLease {
    private holders = 0;

    private isRequired = true;

    private readonly lossListeners = new Set<(loss: SecureEncryptedStoreLoss) => void>();

    constructor(
        private readonly secretStore: DesktopSecretStoreBridge,
        private readonly logger: Logger
    ) {}

    public retain(): void {
        this.holders += 1;
    }

    public release(): void {
        this.holders -= 1;

        if (this.holders === 0 && this.isRequired) {
            this.secretStore.lockSecureEncrypted().catch((error: unknown) => {
                this.logger.error('the secure store was not locked', error);
            });
        }
    }

    public async hold<T>(operation: () => Promise<T>): Promise<T> {
        this.retain();

        try {
            return await operation();
        } finally {
            this.release();
        }
    }

    public async open(isWrite: boolean): Promise<SecureAccess> {
        if (!this.isRequired) {
            return 'notRequired';
        }

        const { state } = await this.secretStore.openSecureEncrypted(isWrite);

        switch (state) {
            case 'notRequired':
                this.isRequired = false;

                return state;
            case 'opened':
            case 'absent':
                return state;
            case 'cancelled':
                throw new SecurityCheckCancelledError();
            case 'lost':
            case 'mismatch':
                this.lossListeners.forEach(notify => notify(state));

                throw new Error(`The secure store is ${state}`);
            case 'unsupported':
            case 'failed':
                throw new Error(`The secure store did not open: ${state}`);
        }
    }

    public onLoss(listener: (loss: SecureEncryptedStoreLoss) => void): () => void {
        this.lossListeners.add(listener);

        return () => {
            this.lossListeners.delete(listener);
        };
    }

    // only a write may create the scope: reading or clearing one that was never written answers empty, with no prompt
    public guard(storage: IEnumerableStorage): IEnumerableStorage {
        const whenPresent = <T>(empty: T, operation: () => Promise<T>): Promise<T> =>
            this.hold(async () => ((await this.open(false)) === 'absent' ? empty : operation()));

        return {
            getItem: key => whenPresent<string | null>(null, () => storage.getItem(key)),
            setItem: (key, value) =>
                this.hold(async () => {
                    await this.open(true);

                    return storage.setItem(key, value);
                }),
            removeItem: key => whenPresent(undefined, () => storage.removeItem(key)),
            clear: () => whenPresent(undefined, () => storage.clear()),
            getAllKeys: () => whenPresent<string[]>([], () => storage.getAllKeys()),
            getKeysWithPrefix: prefix =>
                whenPresent<string[]>([], () => storage.getKeysWithPrefix(prefix)),
            removeItemsWithPrefix: prefix =>
                whenPresent(undefined, () => storage.removeItemsWithPrefix(prefix))
        };
    }
}
