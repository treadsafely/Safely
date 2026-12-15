import fs from 'node:fs/promises';

import type { Logger } from '@safely/sync';

import type { EncryptedKeySession } from './encrypted-key-session';
import type { HelloSealedKey } from './hello-sealed-key';
import type { SealedHeader, SealedHeaderFile } from './sealed-header-file';
import type { SecureEncryptedOpenOutcome } from '../../../shared/ipc';
import type { HelloSignResult } from '../../plugins/windows-security';
import { isMissingFile } from '../../utils/missing-file';
import { SecretStoreError } from '../secret-store-error';

// the data key of the `secureEncrypted` scope: opened by a Hello signature per action, wiped on close — see .claude/rules/desktop-secret-store-windows.md
export class SecureEncryptedKeySession {
    private key: Buffer | null = null;

    private openQueue: Promise<unknown> = Promise.resolve();

    private closeCount = 0;

    constructor(
        private readonly sealedKey: HelloSealedKey<'secureEncrypted'>,
        private readonly primary: EncryptedKeySession,
        private readonly headerFile: SealedHeaderFile,
        private readonly scopePath: string,
        private readonly initialiseScope: () => Promise<void>,
        private readonly logger: Logger
    ) {}

    public getDataKey(): Buffer {
        if (!this.key) {
            throw new SecretStoreError('UNAVAILABLE');
        }

        return this.key;
    }

    public open(
        windowHandle: Buffer | null,
        isWrite: boolean
    ): Promise<SecureEncryptedOpenOutcome> {
        const closeCount = this.closeCount;
        const outcome = this.openQueue.then(() =>
            this.openOnce(windowHandle, isWrite, closeCount).catch(
                (error: unknown): SecureEncryptedOpenOutcome => {
                    this.logger.error('the secure scope could not be opened', error);
                    this.wipe();

                    return { state: 'failed' };
                }
            )
        );

        this.openQueue = outcome;

        return outcome;
    }

    public close(): void {
        this.closeCount += 1;
        this.wipe();
    }

    private wipe(): void {
        this.key?.fill(0);
        this.key = null;
    }

    private async openOnce(
        windowHandle: Buffer | null,
        isWrite: boolean,
        closeCount: number
    ): Promise<SecureEncryptedOpenOutcome> {
        // a close that came after the request must win, or nothing would ever wipe the key
        if (closeCount !== this.closeCount) {
            return { state: 'failed' };
        }

        if (this.key) {
            return { state: 'opened' };
        }

        const read = await this.headerFile.read();

        if (read.kind === 'unreadable') {
            this.logger.warn('the secure scope header cannot be read');

            return { state: 'lost' };
        }

        const hasScopeData = await this.hasScopeData();

        if ((read.kind === 'present') !== hasScopeData) {
            this.logger.warn('the secure scope header and its file do not come together');

            return { state: 'lost' };
        }

        if (read.kind === 'absent' && !isWrite) {
            return { state: 'absent' };
        }

        const installId = await this.primary.readInstallId();

        if (installId === null) {
            return { state: 'lost' };
        }

        if (read.kind === 'present' && read.header.installId !== installId) {
            return { state: 'mismatch' };
        }

        if (read.kind === 'absent') {
            return this.createScope(installId, windowHandle, closeCount);
        }

        const key = await this.openKey(read.header, windowHandle);

        if (!Buffer.isBuffer(key)) {
            return { state: key };
        }

        if (closeCount !== this.closeCount) {
            key.fill(0);

            return { state: 'failed' };
        }

        this.key = key;

        return { state: 'opened' };
    }

    private async openKey(
        header: SealedHeader,
        windowHandle: Buffer | null
    ): Promise<Buffer | SecureEncryptedOpenFailure> {
        const opening = await this.sealedKey.open(header, windowHandle);

        if (opening.status === 'mismatch') {
            this.logger.warn('the secure scope header is not of this TPM and this credential');

            return 'mismatch';
        }

        return opening.status === 'opened' ? opening.key : failureOf(opening.status);
    }

    // the header never stays without its file: a later open would read that pair as a loss
    private async createScope(
        installId: string,
        windowHandle: Buffer | null,
        closeCount: number
    ): Promise<SecureEncryptedOpenOutcome> {
        /* `open`: the credential is the launch-time one, this session never creates its own */
        const creation = await this.sealedKey.create(installId, windowHandle);

        if (creation.status !== 'created') {
            return { state: failureOf(creation.status) };
        }

        const { key, header } = creation;

        if (closeCount !== this.closeCount) {
            key.fill(0);

            return { state: 'failed' };
        }

        // set before the writes: a close that lands during them wipes it, and the scope write then fails
        this.key = key;

        try {
            await this.headerFile.write(header);
            await this.initialiseScope();
        } catch (error) {
            await this.headerFile.remove().catch((removeError: unknown) => {
                this.logger.warn('the secure scope header was not removed', removeError);
            });

            throw error;
        }

        return { state: 'opened' };
    }

    private async hasScopeData(): Promise<boolean> {
        try {
            return (await fs.stat(this.scopePath)).size > 0;
        } catch (error) {
            if (isMissingFile(error)) {
                return false;
            }

            throw error;
        }
    }
}

type SecureEncryptedOpenFailure = Exclude<
    SecureEncryptedOpenOutcome['state'],
    'notRequired' | 'opened' | 'absent'
>;

function failureOf(
    status: Exclude<HelloSignResult['status'], 'signed'>
): SecureEncryptedOpenFailure {
    return status === 'notFound' ? 'lost' : status;
}
