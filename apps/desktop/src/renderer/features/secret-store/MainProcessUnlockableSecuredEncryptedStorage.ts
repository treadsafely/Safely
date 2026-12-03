import type { IEnumerableStorage } from '@safely/core';
import { TreeStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import type { IUnlockableSecuredEncryptedStorage } from '@safely/ux';
import { SecurityCheckCancelledError } from '@safely/ux';

import type { DesktopSecretStoreBridge } from '../../../shared/bridge';

type SecretStore = Pick<DesktopSecretStoreBridge, 'openSecureEncrypted' | 'closeSecureEncrypted'>;

// the `secureEncrypted` scope whose key main holds only between an open and a close — see .claude/rules/desktop-secret-store-windows.md
export class MainProcessUnlockableSecuredEncryptedStorage
    extends TreeStorage
    implements IUnlockableSecuredEncryptedStorage
{
    #isLocked = true;

    public get isLocked() {
        return this.#isLocked;
    }

    constructor(
        secureEncryptedStorage: IEnumerableStorage,
        private readonly secretStore: SecretStore,
        private readonly logger: Logger,
        path: string[] = []
    ) {
        const storage: IEnumerableStorage = {
            getItem: key => this.run(false, null, () => secureEncryptedStorage.getItem(key)),
            setItem: (key, value) =>
                this.run(true, undefined, () => secureEncryptedStorage.setItem(key, value)),
            removeItem: key =>
                this.run(false, undefined, () => secureEncryptedStorage.removeItem(key)),
            clear: () => this.run(false, undefined, () => secureEncryptedStorage.clear()),
            getAllKeys: () => this.run(false, [], () => secureEncryptedStorage.getAllKeys()),
            getKeysWithPrefix: prefix =>
                this.run(false, [], () => secureEncryptedStorage.getKeysWithPrefix(prefix)),
            removeItemsWithPrefix: prefix =>
                this.run(false, undefined, () =>
                    secureEncryptedStorage.removeItemsWithPrefix(prefix)
                )
        };

        super(path, storage);
    }

    public async unlock() {
        await this.open(false);
        this.#isLocked = false;
    }

    public UNSAFE_SKIP_SECURITY_CHECK_unlock() {
        this.#isLocked = false;
    }

    public [Symbol.dispose]() {
        this.#isLocked = true;
        this.close();
    }

    private async run<T>(isWrite: boolean, empty: T, operation: () => Promise<T>): Promise<T> {
        const isLocked = this.#isLocked;

        try {
            return (await this.open(isWrite)) === 'absent' ? empty : await operation();
        } finally {
            if (isLocked) {
                this.close();
            }
        }
    }

    private async open(isWrite: boolean): Promise<'opened' | 'absent'> {
        const { state } = await this.secretStore.openSecureEncrypted(isWrite);

        switch (state) {
            case 'opened':
            case 'notRequired':
                return 'opened';
            case 'absent':
                return state;
            case 'cancelled':
                throw new SecurityCheckCancelledError();
            case 'lost':
            case 'mismatch':
            case 'unsupported':
            case 'failed':
                throw new Error(`The secure store did not open: ${state}`);
        }
    }

    private close(): void {
        this.secretStore.closeSecureEncrypted().catch((error: unknown) => {
            this.logger.error('the secure store was not closed', error);
        });
    }
}
