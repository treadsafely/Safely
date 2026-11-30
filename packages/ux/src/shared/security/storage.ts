import type {
    IEnumerableStorage,
    SSecretDecrypted,
    SSecretEncrypted,
    ISecureSecretEncryptor
} from '@safely/core';
import { TreeStorage } from '@safely/core';
import type { ITreeStorage, IVaultSecretEncryptor } from '@safely/sync';

import type { IUnlockableSecuredEncryptedStorage, Security } from './types';

export class UnlockableSecuredEncryptedStorage
    extends TreeStorage
    implements IUnlockableSecuredEncryptedStorage
{
    #isLocked = true;

    #isHeld = false;

    public get isLocked() {
        return this.#isLocked;
    }

    constructor(
        encryptedStorage: IEnumerableStorage,
        private readonly security: Security,
        public path: string[] = []
    ) {
        const storage: IEnumerableStorage = {
            getItem: (key: string) => this.run(() => encryptedStorage.getItem(key)),
            setItem: (key: string, value: string) =>
                this.run(() => encryptedStorage.setItem(key, value)),
            removeItem: (key: string) => this.run(() => encryptedStorage.removeItem(key)),
            clear: () => this.run(() => encryptedStorage.clear()),
            getAllKeys: () => this.run(() => encryptedStorage.getAllKeys()),
            getKeysWithPrefix: (prefix: string) =>
                this.run(() => encryptedStorage.getKeysWithPrefix(prefix)),
            removeItemsWithPrefix: (prefix: string) =>
                this.run(() => encryptedStorage.removeItemsWithPrefix(prefix))
        };

        super(path, storage);
    }

    private async run<T>(operation: () => Promise<T>): Promise<T> {
        if (!this.#isLocked) {
            return operation();
        }

        this.security.retain?.();

        try {
            await this.security.check();

            return await operation();
        } finally {
            this.security.release?.();
        }
    }

    private hold() {
        if (!this.#isHeld) {
            this.#isHeld = true;
            this.security.retain?.();
        }
    }

    private drop() {
        if (this.#isHeld) {
            this.#isHeld = false;
            this.security.release?.();
        }
    }

    public async unlock() {
        this.hold();

        try {
            await this.security.check();
        } catch (error) {
            if (this.#isLocked) {
                this.drop();
            }

            throw error;
        }

        this.#isLocked = false;
    }

    public UNSAFE_SKIP_SECURITY_CHECK_unlock() {
        this.hold();
        this.#isLocked = false;
    }

    public [Symbol.dispose]() {
        this.#isLocked = true;
        this.drop();
    }
}

export class BaseSecureSecretEncryptor implements ISecureSecretEncryptor {
    public readonly kind = 'secure';

    constructor(
        private readonly syncEncryptor: IVaultSecretEncryptor,
        private readonly secureStorage: ITreeStorage
    ) {}

    public encrypt(decryptedSecret: SSecretDecrypted): Promise<SSecretEncrypted> {
        return this.syncEncryptor.encrypt(decryptedSecret, this.secureStorage);
    }

    public decrypt(encryptedSecret: SSecretEncrypted): Promise<SSecretDecrypted> {
        return this.syncEncryptor.decrypt(encryptedSecret, this.secureStorage);
    }
}

export class UnlockableSecureSecretEncryptor implements ISecureSecretEncryptor {
    public readonly kind = 'secure';

    readonly #encryptStorage: IUnlockableSecuredEncryptedStorage;

    readonly #decryptStorage: IUnlockableSecuredEncryptedStorage;

    public get isEncryptLocked() {
        return this.#encryptStorage.isLocked;
    }

    public get isDecryptLocked() {
        return this.#decryptStorage.isLocked;
    }

    constructor(
        private readonly syncEncryptor: IVaultSecretEncryptor,
        getSecureStorage: () => IUnlockableSecuredEncryptedStorage
    ) {
        this.#decryptStorage = getSecureStorage();
        this.#encryptStorage = getSecureStorage();
    }

    public unlockEncryption() {
        return this.#encryptStorage.unlock();
    }

    public unlockDecryption() {
        return this.#decryptStorage.unlock();
    }

    public encrypt(decryptedSecret: SSecretDecrypted): Promise<SSecretEncrypted> {
        return this.syncEncryptor.encrypt(decryptedSecret, this.#encryptStorage);
    }

    public decrypt(encryptedSecret: SSecretEncrypted): Promise<SSecretDecrypted> {
        return this.syncEncryptor.decrypt(encryptedSecret, this.#decryptStorage);
    }

    public [Symbol.dispose]() {
        this.#decryptStorage[Symbol.dispose]();
        this.#encryptStorage[Symbol.dispose]();
    }
}
