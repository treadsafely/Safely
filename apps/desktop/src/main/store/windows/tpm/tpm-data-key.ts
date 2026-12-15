import { createHash, randomBytes } from 'node:crypto';

import { derivationKeyTemplate, policyOfDerivationKey } from './derivation-key';
import {
    bytesToSign,
    nameOf,
    signedPolicyOf,
    tpmSignatureOf,
    verifyingKeyPublicArea
} from './signed-policy';
import type { TpmCommands, TpmObject, TpmPolicySession, TpmSignature } from './tpm-commands';
import { TPM_REASON, TpmError } from './tpm-error';
import type { HelloSignResult } from '../../../plugins/windows-security';

const DATA_KEY_LENGTH = 32;
const NONCE_LENGTH = 32;

export type SignFailure = Exclude<HelloSignResult['status'], 'signed'>;

export type SignBytes = (bytes: Buffer) => Promise<HelloSignResult>;

export type DataKeyCreation =
    { status: 'created'; key: Buffer; object: TpmObject } | { status: SignFailure };

export type DataKeyOpening =
    { status: 'opened'; key: Buffer } | { status: SignFailure | 'mismatch' };

interface SignedProof {
    keyHandle: number;
    policy: Buffer;
    signature: TpmSignature;
}

// the data key of one scope: what a TPM-made HMAC key answers for the scope's label, once the TPM itself has verified a Hello signature over its nonce — see .claude/rules/desktop-secret-store-windows.md
export class TpmDataKey {
    /* the launch key and the secure key share one credential: the label keeps a signature asked for one from opening the other */
    private readonly policyRef: Buffer;

    constructor(
        private readonly commands: TpmCommands,
        private readonly label: Buffer
    ) {
        this.policyRef = createHash('sha256').update(label).digest();
    }

    public async create(sign: SignBytes): Promise<DataKeyCreation> {
        try {
            if (!(await this.commands.hasStorageRootKey())) {
                return { status: 'unsupported' };
            }

            const session = await this.commands.startPolicySession(randomBytes(NONCE_LENGTH));
            const signed = await sign(bytesToSign(session.nonce, this.policyRef));

            if (signed.status !== 'signed') {
                return { status: signed.status };
            }

            const publicArea = verifyingKeyPublicArea(signed.publicKey);
            const signature = this.signatureOf(signed, session);

            if (!publicArea || !signature) {
                return { status: 'unsupported' };
            }

            const proof = await this.proofOf(publicArea, signature);
            const object = await this.commands.create(derivationKeyTemplate(proof.policy));

            if (!policyOfDerivationKey(object.publicArea)?.equals(proof.policy)) {
                throw new Error('The TPM created an object other than the one asked for');
            }

            const key = await this.derive(await this.commands.load(object), session, proof);

            return { status: 'created', key, object };
        } catch (error) {
            if (error instanceof TpmError && error.isUnavailable) {
                return { status: 'unsupported' };
            }

            throw error;
        }
    }

    // `mismatch` is only what is known for certain: an object that is not ours, not this TPM's, or not this credential's
    public async open(object: TpmObject, sign: SignBytes): Promise<DataKeyOpening> {
        const policy = policyOfDerivationKey(object.publicArea);

        if (!policy) {
            return { status: 'mismatch' };
        }

        const objectHandle = await this.loadOrNull(object);

        if (objectHandle === null) {
            return { status: 'mismatch' };
        }

        const session = await this.commands.startPolicySession(randomBytes(NONCE_LENGTH));
        const signed = await sign(bytesToSign(session.nonce, this.policyRef));

        if (signed.status !== 'signed') {
            return { status: signed.status };
        }

        /* computed from the key Hello answered with, never from the file: the file is what an attacker writes */
        const publicArea = verifyingKeyPublicArea(signed.publicKey);

        if (!publicArea) {
            throw new Error('Windows Hello answered a public key the store cannot use');
        }

        if (!signedPolicyOf(nameOf(publicArea), this.policyRef).equals(policy)) {
            return { status: 'mismatch' };
        }

        const signature = this.signatureOf(signed, session);

        if (!signature) {
            throw new Error('Windows Hello signed in a scheme this build does not know');
        }

        const proof = await this.proofOf(publicArea, signature);

        return { status: 'opened', key: await this.derive(objectHandle, session, proof) };
    }

    private signatureOf(
        signed: Extract<HelloSignResult, { status: 'signed' }>,
        session: TpmPolicySession
    ): TpmSignature | null {
        return tpmSignatureOf(
            signed.signature,
            signed.publicKey,
            bytesToSign(session.nonce, this.policyRef)
        );
    }

    private async proofOf(publicArea: Buffer, signature: TpmSignature): Promise<SignedProof> {
        const key = await this.commands.loadExternal(publicArea);

        if (!key.name.equals(nameOf(publicArea))) {
            throw new Error('The TPM names the signing key differently than computed');
        }

        return {
            keyHandle: key.handle,
            policy: signedPolicyOf(key.name, this.policyRef),
            signature
        };
    }

    private async derive(
        objectHandle: number,
        session: TpmPolicySession,
        proof: SignedProof
    ): Promise<Buffer> {
        await this.commands.policySigned(session, proof.keyHandle, this.policyRef, proof.signature);

        const key = await this.commands.hmac(objectHandle, session.handle, this.label);

        try {
            /* a TPM has room for three loaded objects; a failed operation leaves its own to the closing of the context */
            await this.commands.flush(objectHandle);
            await this.commands.flush(proof.keyHandle);

            if (key.length !== DATA_KEY_LENGTH) {
                throw new Error('The TPM answered a data key of an unexpected length');
            }
        } catch (error) {
            key.fill(0);

            throw error;
        }

        return key;
    }

    // null for the one refusal that is certain: the object was not made by this TPM under this parent
    private async loadOrNull(object: TpmObject): Promise<number | null> {
        try {
            return await this.commands.load(object);
        } catch (error) {
            if (error instanceof TpmError && error.is(TPM_REASON.integrity)) {
                return null;
            }

            throw error;
        }
    }
}
