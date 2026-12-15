import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';

import type { Logger } from '@safely/sync';

import { credentialNameOf } from './hello-sealed-key';
import type { HelloSealedKey, SealedKeyCreation } from './hello-sealed-key';
import type { SealedHeader, SealedHeaderFile, SealedHeaderRead } from './sealed-header-file';
import type { EncryptedOpenFailure, EncryptedOpenOutcome } from '../../../shared/ipc';
import type {
    HelloKeyBacking,
    HelloSignResult,
    WindowsHello
} from '../../plugins/windows-security';
import { isMissingFile } from '../../utils/missing-file';
import { SecretStoreError } from '../secret-store-error';

// the data key of the `encrypted` scope: opened once per launch, open until quit — see .claude/rules/desktop-secret-store-windows.md
export class EncryptedKeySession {
    private key: Buffer | null = null;

    private pendingOpen: Promise<EncryptedOpenOutcome> | null = null;

    constructor(
        private readonly hello: WindowsHello,
        private readonly sealedKey: HelloSealedKey<'encrypted'>,
        private readonly headerFile: SealedHeaderFile,
        private readonly scopePaths: readonly string[],
        private readonly logger: Logger
    ) {}

    public getDataKey(): Buffer {
        if (!this.key) {
            throw new SecretStoreError('UNAVAILABLE');
        }

        return this.key;
    }

    // single-flight: a reload or a second retry while the prompt is up must not raise another
    public open(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        if (this.key) {
            return Promise.resolve({
                state: 'opened',
                isPresenceVerified: false,
                hasKeyWarning: false
            });
        }

        if (!this.pendingOpen) {
            this.pendingOpen = this.openOnce(windowHandle)
                .catch((error: unknown): EncryptedOpenOutcome => {
                    this.logger.error('the sealed store could not be opened', error);

                    return { state: 'failed' };
                })
                .finally(() => {
                    this.pendingOpen = null;
                });
        }

        return this.pendingOpen;
    }

    public close(): void {
        this.key?.fill(0);
        this.key = null;
    }

    public async isInitialised(): Promise<boolean> {
        const read = await this.headerFile.read();

        return read.kind !== 'absent' || (await this.hasScopeData());
    }

    public async readInstallId(): Promise<string | null> {
        const read = await this.headerFile.read();

        return read.kind === 'present' ? read.header.installId : null;
    }

    public async readCredentialName(): Promise<string | null> {
        const installId = await this.readInstallId();

        return installId === null ? null : credentialNameOf(installId);
    }

    // best-effort: an orphaned credential is harmless, it only piles up in the NGC container
    public async discardCredential(credentialName: string): Promise<void> {
        try {
            await this.hello.deleteCredential(credentialName);
        } catch (error) {
            this.logger.warn('the Windows Hello credential was not deleted', error);
        }
    }

    private async openOnce(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        const read = await this.headerFile.read();

        if (read.kind === 'unreadable') {
            this.logger.warn('the sealed store header cannot be read');

            return { state: 'lost' };
        }

        if (read.kind === 'absent' && (await this.hasScopeData())) {
            this.logger.warn('the sealed store header is missing while the scope files exist');

            return { state: 'lost' };
        }

        if (!(await this.hello.isSupported())) {
            return { state: 'unsupported' };
        }

        if (read.kind === 'present') {
            return this.openKey(read.header, windowHandle);
        }

        return this.createKey(windowHandle);
    }

    private async openKey(
        header: SealedHeader,
        windowHandle: Buffer | null
    ): Promise<EncryptedOpenOutcome> {
        const opening = await this.sealedKey.open(header, windowHandle);

        if (opening.status === 'mismatch') {
            this.logger.warn('the sealed store header is not of this TPM and this credential');

            return { state: 'mismatch' };
        }

        if (opening.status !== 'opened') {
            return { state: failureOf(opening.status, 'present') };
        }

        this.key = opening.key;

        return { state: 'opened', isPresenceVerified: true, hasKeyWarning: false };
    }

    // a first launch that stops after the credential exists deletes it, or every retry leaves one behind
    private async createKey(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        const installId = randomBytes(16).toString('hex');
        const credentialName = credentialNameOf(installId);

        let creation: SealedKeyCreation | null = null;

        try {
            creation = await this.sealedKey.create(installId, windowHandle);

            if (creation.status !== 'created') {
                await this.discardCredential(credentialName);

                return { state: failureOf(creation.status, 'absent') };
            }

            await this.headerFile.write(creation.header);
        } catch (error) {
            if (creation?.status === 'created') {
                creation.key.fill(0);
            }

            await this.discardCredential(credentialName);

            throw error;
        }

        const keyBacking = await this.readKeyBacking(credentialName);
        const hasKeyWarning = keyBacking !== 'hardware';

        if (hasKeyWarning) {
            this.logger.warn(`the Windows Hello key of the sealed store: ${keyBacking}`);
        }

        this.key = creation.key;

        return { state: 'opened', isPresenceVerified: true, hasKeyWarning };
    }

    // asked once the header is written, and never the reason a store is not created: the answer only warns
    private async readKeyBacking(credentialName: string): Promise<HelloKeyBacking> {
        try {
            return await this.hello.readKeyBacking(credentialName);
        } catch (error) {
            this.logger.warn('the backing of the Windows Hello key was not read', error);

            return 'unknown';
        }
    }

    // a stat failure that is not an absent file must surface, or a new header goes over data
    private async hasScopeData(): Promise<boolean> {
        for (const scopePath of this.scopePaths) {
            try {
                if ((await fs.stat(scopePath)).size > 0) {
                    return true;
                }
            } catch (error) {
                if (!isMissingFile(error)) {
                    throw error;
                }
            }
        }

        return false;
    }
}

function failureOf(
    status: Exclude<HelloSignResult['status'], 'signed'>,
    headerKind: SealedHeaderRead['kind']
): EncryptedOpenFailure {
    if (status === 'notFound') {
        return headerKind === 'present' ? 'lost' : 'failed';
    }

    return status;
}
