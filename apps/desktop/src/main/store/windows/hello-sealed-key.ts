import type { Logger } from '@safely/sync';

import { HEADER_VERSION } from './sealed-header-file';
import type { SealedHeader } from './sealed-header-file';
import { checkSignedPolicy } from './tpm/signed-policy-check';
import { withTpm } from './tpm/tpm-commands';
import { TpmDataKey } from './tpm/tpm-data-key';
import type { SignBytes } from './tpm/tpm-data-key';
import type {
    HelloCredentialMode,
    HelloSignResult,
    WindowsHello,
    WindowsTpm
} from '../../plugins/windows-security';
import type { SecretScope } from '../types';

const CREDENTIAL_PREFIX = 'com.safely.wallet-desktop.';

/* part of what the TPM seals a key for: changing one abandons every store sealed under it */
const KEY_INFO: Record<SecretScope, string> = {
    encrypted: 'safely-desktop-hello-encrypted-v2',
    secureEncrypted: 'safely-desktop-hello-secure-encrypted-v2'
};

/* the launch scope makes the install's credential, the other seals a second key under the one that exists */
const CREDENTIAL_MODE: Record<SecretScope, HelloCredentialMode> = {
    encrypted: 'create',
    secureEncrypted: 'open'
};

export const credentialNameOf = (installId: string): string => CREDENTIAL_PREFIX + installId;

type SignFailure = Exclude<HelloSignResult['status'], 'signed'>;

export type SealedKeyCreation =
    { status: 'created'; key: Buffer; header: SealedHeader } | { status: SignFailure };

export type SealedKeyOpening =
    { status: 'opened'; key: Buffer } | { status: SignFailure | 'mismatch' };

// the data key of one scope, sealed in the TPM under the install's Windows Hello credential — see .claude/rules/desktop-secret-store-windows.md
export class HelloSealedKey<Scope extends SecretScope> {
    constructor(
        private readonly windowsSecurity: WindowsHello & WindowsTpm,
        public readonly scope: Scope,
        private readonly logger: Logger
    ) {}

    // the scope that makes the credential first checks that this TPM can seal under one
    public create(installId: string, windowHandle: Buffer | null): Promise<SealedKeyCreation> {
        const mode = CREDENTIAL_MODE[this.scope];

        return withTpm(this.windowsSecurity, async commands => {
            if (mode === 'create') {
                const check = await checkSignedPolicy(commands);

                if (!check.isSupported) {
                    this.logger.warn(`the TPM cannot seal the store: ${check.reason}`);

                    return { status: 'unsupported' };
                }
            }

            const creation = await new TpmDataKey(commands, this.labelOf(installId)).create(
                this.signerOf(installId, mode, windowHandle)
            );

            if (creation.status !== 'created') {
                return creation;
            }

            return {
                status: 'created',
                key: creation.key,
                header: {
                    version: HEADER_VERSION,
                    installId,
                    privateArea: creation.object.privateArea.toString('base64'),
                    publicArea: creation.object.publicArea.toString('base64')
                }
            };
        });
    }

    public open(header: SealedHeader, windowHandle: Buffer | null): Promise<SealedKeyOpening> {
        const object = {
            privateArea: Buffer.from(header.privateArea, 'base64'),
            publicArea: Buffer.from(header.publicArea, 'base64')
        };

        return withTpm(this.windowsSecurity, commands =>
            new TpmDataKey(commands, this.labelOf(header.installId)).open(
                object,
                this.signerOf(header.installId, 'open', windowHandle)
            )
        );
    }

    /* the scope and the install: a key sealed for one of either is not opened as another */
    private labelOf(installId: string): Buffer {
        return Buffer.from(`${KEY_INFO[this.scope]}\u0000${installId}`, 'utf8');
    }

    private signerOf(
        installId: string,
        mode: HelloCredentialMode,
        windowHandle: Buffer | null
    ): SignBytes {
        return bytes =>
            this.windowsSecurity.sign(credentialNameOf(installId), mode, bytes, windowHandle);
    }
}
