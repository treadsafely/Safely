import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';

import type { Logger } from '@safely/sync';

import { SealedHeaderFile } from './sealed-header-file';
import type { SealedHeader, SealedHeaderRead } from './sealed-header-file';
import { openDataKey, sealNewDataKey } from './sealed-key-crypto';
import type { SealedDataKey } from './sealed-key-crypto';
import type { EncryptedOpenFailure, EncryptedOpenOutcome } from '../../../shared/ipc';
import type { HelloKeyBacking, HelloSignResult, WindowsHello } from '../../plugins/hello';
import { isMissingFile } from '../../utils/missing-file';
import { SecretStoreError } from '../secret-store-error';

const KEY_INFO = 'safely-desktop-hello-encrypted-v1';
const CREDENTIAL_PREFIX = 'com.safely.wallet-desktop.';

export const credentialNameOf = (installId: string): string => CREDENTIAL_PREFIX + installId;

// the data key of the `encrypted` scope: unwrapped once per launch, held until quit — see .claude/rules/desktop-secret-store-windows.md
export class EncryptedKeySession {
    private key: Buffer | null = null;

    private pendingOpen: Promise<EncryptedOpenOutcome> | null = null;

    constructor(
        private readonly hello: WindowsHello,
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
            return this.unwrapKey(read.header, windowHandle);
        }

        return this.createKey(windowHandle);
    }

    private async unwrapKey(
        header: SealedHeader,
        windowHandle: Buffer | null
    ): Promise<EncryptedOpenOutcome> {
        const signed = await this.hello.sign(
            credentialNameOf(header.installId),
            'open',
            Buffer.from(header.challenge, 'base64'),
            windowHandle
        );

        if (signed.status !== 'signed') {
            return { state: failureOf(signed.status, 'present') };
        }

        const key = openDataKey(signed.signature, header, KEY_INFO);

        if (!key) {
            this.logger.warn('the sealed store header does not open with this signature');

            return { state: 'mismatch' };
        }

        this.key = key;

        return { state: 'opened', isPresenceVerified: true, hasKeyWarning: false };
    }

    // a first launch that stops after the credential exists deletes it, or every retry leaves one behind
    private async createKey(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        const draft = SealedHeaderFile.draft(randomBytes(16).toString('hex'));
        const credentialName = credentialNameOf(draft.installId);

        let sealed: SealedDataKey | null = null;

        try {
            const signed = await this.hello.sign(
                credentialName,
                'create',
                Buffer.from(draft.challenge, 'base64'),
                windowHandle
            );

            if (signed.status !== 'signed') {
                await this.discardCredential(credentialName);

                return { state: failureOf(signed.status, 'absent') };
            }

            sealed = sealNewDataKey(signed.signature, signed.publicKey, draft, KEY_INFO);

            if (!sealed) {
                this.logger.warn('Windows Hello signs in a scheme the sealed store cannot rely on');
                await this.discardCredential(credentialName);

                return { state: 'unsupported' };
            }

            await this.headerFile.write(sealed.header);
        } catch (error) {
            sealed?.key.fill(0);
            await this.discardCredential(credentialName);

            throw error;
        }

        const keyBacking = await this.readKeyBacking(credentialName);
        const hasKeyWarning = keyBacking !== 'hardware';

        if (hasKeyWarning) {
            this.logger.warn(`the Windows Hello key of the sealed store: ${keyBacking}`);
        }

        this.key = sealed.key;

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
