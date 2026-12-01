import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';

import type { Logger } from '@safely/sync';

import { SealedHeaderFile } from './sealed-header-file';
import type { SealedHeader, SealedHeaderRead } from './sealed-header-file';
import { DATA_KEY_LENGTH, deriveWrappingKey, unwrap, wrap } from './sealed-key-crypto';
import type { EncryptedOpenOutcome } from '../../../shared/ipc';
import type { HelloSignResult, WindowsHello } from '../../plugins/hello';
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
            return Promise.resolve({ state: 'opened', isPresenceVerified: false });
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
            return { state: outcomeOf(signed.status, 'present') };
        }

        const wrappingKey = deriveWrappingKey(signed.signature, header, KEY_INFO);

        try {
            const key = unwrap(wrappingKey, header);

            if (!key) {
                this.logger.warn('the sealed store header does not open with this signature');

                return { state: 'mismatch' };
            }

            this.key = key;
        } finally {
            wrappingKey.fill(0);
            signed.signature.fill(0);
        }

        return { state: 'opened', isPresenceVerified: true };
    }

    // a first launch that stops after the credential exists deletes it, or every retry leaves one behind
    private async createKey(windowHandle: Buffer | null): Promise<EncryptedOpenOutcome> {
        const draft = SealedHeaderFile.draft(randomBytes(16).toString('hex'));
        const credentialName = credentialNameOf(draft.installId);

        try {
            const signed = await this.hello.sign(
                credentialName,
                'create',
                Buffer.from(draft.challenge, 'base64'),
                windowHandle
            );

            if (signed.status !== 'signed') {
                await this.discardCredential(credentialName);

                return { state: outcomeOf(signed.status, 'absent') };
            }

            const wrappingKey = deriveWrappingKey(signed.signature, draft, KEY_INFO);

            try {
                const key = randomBytes(DATA_KEY_LENGTH);
                await this.headerFile.write({
                    ...draft,
                    wrappedDataKey: wrap(wrappingKey, draft, key)
                });

                this.key = key;
            } finally {
                wrappingKey.fill(0);
                signed.signature.fill(0);
            }
        } catch (error) {
            await this.discardCredential(credentialName);

            throw error;
        }

        return { state: 'opened', isPresenceVerified: true };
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

function outcomeOf(
    status: Exclude<HelloSignResult['status'], 'signed'>,
    headerKind: SealedHeaderRead['kind']
): Exclude<EncryptedOpenOutcome['state'], 'opened'> {
    if (status === 'notFound') {
        return headerKind === 'present' ? 'lost' : 'failed';
    }

    return status;
}
