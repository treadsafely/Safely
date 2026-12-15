import fs from 'node:fs/promises';
import path from 'node:path';

import type { Logger } from '@safely/sync';

import { CachedJsonStore } from '../cached-json-store';
import { EncryptedKeySession } from './encrypted-key-session';
import { HelloSealedKey } from './hello-sealed-key';
import { JsonStore } from '../json-store';
import { SealedCodec } from './sealed-codec';
import { SealedHeaderFile } from './sealed-header-file';
import { SecureEncryptedKeySession } from './secure-encrypted-key-session';
import type { SecureEncryptedOpenOutcome, EncryptedOpenOutcome } from '../../../shared/ipc';
import type { WindowsSecurity } from '../../plugins/windows-security';
import type { SecretBackend, SecretScope } from '../types';

const ENCRYPTED_HEADER_FILE = 'sealed-encrypted-key.json';
const SECURE_ENCRYPTED_HEADER_FILE = 'sealed-secure-encrypted-key.json';

const SCOPE_FILE: Record<SecretScope, string> = {
    encrypted: 'sealed-encrypted.json',
    secureEncrypted: 'sealed-secure-encrypted.json'
};

export class SealedBackend implements SecretBackend {
    public readonly encryptedStore: CachedJsonStore;

    public readonly secureEncryptedStore: JsonStore;

    private readonly encryptedSession: EncryptedKeySession;

    private readonly secureEncryptedSession: SecureEncryptedKeySession;

    private readonly encryptedHeaderPath: string;

    private readonly secureEncryptedHeaderPath: string;

    constructor(
        private readonly windowsSecurity: WindowsSecurity,
        directory: string,
        private readonly logger: Logger
    ) {
        this.encryptedHeaderPath = path.join(directory, ENCRYPTED_HEADER_FILE);
        this.secureEncryptedHeaderPath = path.join(directory, SECURE_ENCRYPTED_HEADER_FILE);

        const scopePaths: Record<SecretScope, string> = {
            encrypted: path.join(directory, SCOPE_FILE.encrypted),
            secureEncrypted: path.join(directory, SCOPE_FILE.secureEncrypted)
        };

        this.encryptedSession = new EncryptedKeySession(
            windowsSecurity,
            new HelloSealedKey(windowsSecurity, 'encrypted', logger),
            new SealedHeaderFile(this.encryptedHeaderPath),
            [...Object.values(scopePaths), this.secureEncryptedHeaderPath],
            logger
        );
        this.secureEncryptedSession = new SecureEncryptedKeySession(
            new HelloSealedKey(windowsSecurity, 'secureEncrypted', logger),
            this.encryptedSession,
            new SealedHeaderFile(this.secureEncryptedHeaderPath),
            scopePaths.secureEncrypted,
            () => this.secureEncryptedStore.clear(),
            logger
        );
        this.encryptedStore = new CachedJsonStore(
            scopePaths.encrypted,
            new SealedCodec(this.encryptedSession, 'encrypted')
        );
        this.secureEncryptedStore = new JsonStore(
            scopePaths.secureEncrypted,
            new SealedCodec(this.secureEncryptedSession, 'secureEncrypted')
        );
    }

    public openEncrypted(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        return this.encryptedSession.open(windowHandle);
    }

    public areSecretStoresInitialised(): Promise<boolean> {
        return this.encryptedSession.isInitialised();
    }

    public openSecureEncrypted(
        windowHandle: Buffer | null,
        isWrite: boolean
    ): Promise<SecureEncryptedOpenOutcome> {
        return this.secureEncryptedSession.open(windowHandle, isWrite);
    }

    public closeSecureEncrypted(): void {
        this.secureEncryptedSession.close();
    }

    // best-effort: a process that could not be narrowed still runs, exactly as exposed as before
    public protectProcess(processId: number | null): void {
        try {
            this.windowsSecurity.protectProcess(processId);
        } catch (error) {
            this.logger.warn('a process was left open to the other processes of the user', error);
        }
    }

    public async eraseSecretStores(): Promise<void> {
        this.encryptedSession.close();
        this.secureEncryptedSession.close();

        const credentialName = await this.encryptedSession.readCredentialName();

        await Promise.all([this.encryptedStore.erase(), this.secureEncryptedStore.erase()]);
        await Promise.all([
            fs.rm(this.secureEncryptedHeaderPath, { force: true }),
            fs.rm(this.encryptedHeaderPath, { force: true })
        ]);

        if (credentialName !== null) {
            await this.encryptedSession.discardCredential(credentialName);
        }
    }

    // both answer false on a platform failure, as the keychain backend does: the caller's next move is the passcode
    public async isPresenceCheckAvailable(): Promise<boolean> {
        try {
            return await this.windowsSecurity.isSupported();
        } catch (error) {
            this.logger.warn('Windows Hello did not answer whether it is available', error);

            return false;
        }
    }

    public async verifyPresence(windowHandle: Buffer | null, message: string): Promise<boolean> {
        try {
            return await this.windowsSecurity.verifyPresence(windowHandle, message);
        } catch (error) {
            this.logger.warn('Windows Hello did not verify the presence', error);

            return false;
        }
    }
}
