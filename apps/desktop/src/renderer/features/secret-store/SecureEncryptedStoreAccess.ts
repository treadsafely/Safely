import type { IEnumerableStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import { SecurityCheckCancelledError } from '@safely/ux';

import type { DesktopSecretStoreBridge } from '../../../shared/bridge';
import type { EncryptedOpenFailure, SecureEncryptedOpenOutcome } from '../../../shared/ipc';

export type SecureEncryptedOpenState = Extract<
    SecureEncryptedOpenOutcome['state'],
    'notRequired' | 'opened' | 'absent'
>;

export type SecureEncryptedStoreLoss = Extract<EncryptedOpenFailure, 'lost' | 'mismatch'>;

// the renderer's way to the `secureEncrypted` scope, whose key main holds only between an open and a close — see .claude/rules/desktop-secret-store-windows.md
export class SecureEncryptedStoreAccess {
    private isRequired = true;

    private readonly lossListeners = new Set<(loss: SecureEncryptedStoreLoss) => void>();

    constructor(
        private readonly secretStore: DesktopSecretStoreBridge,
        private readonly logger: Logger
    ) {}

    public close(): void {
        if (!this.isRequired) {
            return;
        }

        this.secretStore.closeSecureEncrypted().catch((error: unknown) => {
            this.logger.error('the secure store was not closed', error);
        });
    }

    public async open(isWrite: boolean): Promise<SecureEncryptedOpenState> {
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
        const whenPresent = async <T>(empty: T, operation: () => Promise<T>): Promise<T> =>
            (await this.open(false)) === 'absent' ? empty : operation();

        return {
            getItem: key => whenPresent<string | null>(null, () => storage.getItem(key)),
            setItem: async (key, value) => {
                await this.open(true);

                return storage.setItem(key, value);
            },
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
