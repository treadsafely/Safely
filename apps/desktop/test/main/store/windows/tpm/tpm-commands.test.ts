import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFakeTpm } from './fake-tpm';
import { FIXED_NAME, FIXED_PUBLIC_KEY } from './fixtures';
import { softwareSigner } from './software-signer';
import { TPM_DEVICES } from './tpm-devices';
import type { WindowsTpm } from '../../../../../src/main/plugins/windows-security';
import { derivationKeyTemplate } from '../../../../../src/main/store/windows/tpm/derivation-key';
import {
    bytesToSign,
    nameOf,
    signedPolicyOf,
    tpmSignatureOf,
    verifyingKeyPublicArea
} from '../../../../../src/main/store/windows/tpm/signed-policy';
import { PASSWORD_SESSION, withTpm } from '../../../../../src/main/store/windows/tpm/tpm-commands';
import type {
    TpmCommands,
    TpmPolicySession,
    TpmSignature
} from '../../../../../src/main/store/windows/tpm/tpm-commands';
import { TPM_REASON, TpmError } from '../../../../../src/main/store/windows/tpm/tpm-error';
import { TpmWriter } from '../../../../../src/main/store/windows/tpm/tpm-wire';

const POLICY_REF = createHash('sha256').update('test-label').digest();
const DATA = Buffer.from('test-label');
const signer = softwareSigner(0);

function requirePublicArea(spki: Buffer): Buffer {
    const publicArea = verifyingKeyPublicArea(spki);

    if (!publicArea) {
        throw new Error('The test key has no TPM public area');
    }

    return publicArea;
}

async function signatureFor(session: TpmPolicySession, policyRef: Buffer): Promise<TpmSignature> {
    const bytes = bytesToSign(session.nonce, policyRef);
    const signed = await signer.pkcs1(bytes);
    const signature =
        signed.status === 'signed'
            ? tpmSignatureOf(signed.signature, signer.publicKey, bytes)
            : null;

    if (!signature) {
        throw new Error('The test key did not sign');
    }

    return signature;
}

// a loaded key under the test signer's policy, and the signer's key loaded to verify with
async function prepare(
    commands: TpmCommands
): Promise<{ keyHandle: number; verifierHandle: number }> {
    const publicArea = requirePublicArea(signer.publicKey);
    const policy = signedPolicyOf(nameOf(publicArea), POLICY_REF);
    const object = await commands.create(derivationKeyTemplate(policy));

    return {
        keyHandle: await commands.load(object),
        verifierHandle: (await commands.loadExternal(publicArea)).handle
    };
}

const refusalOf = async (attempt: Promise<unknown>): Promise<TpmError> => {
    const error = await attempt.then(
        () => null,
        (reason: unknown) => reason
    );

    if (!(error instanceof TpmError)) {
        throw new Error('The TPM did not refuse');
    }

    return error;
};

describe.each(TPM_DEVICES)('TpmCommands on $name', ({ connect }) => {
    let device: WindowsTpm;
    let disconnect: () => Promise<void>;

    beforeAll(async () => {
        ({ device, disconnect } = await connect());
    });

    afterAll(() => disconnect());

    it('finds the storage root key', async () => {
        expect(await withTpm(device, commands => commands.hasStorageRootKey())).toBe(true);
    });

    it('is given the name it computed for a key', async () => {
        const loaded = await withTpm(device, commands =>
            commands.loadExternal(requirePublicArea(FIXED_PUBLIC_KEY))
        );

        expect(loaded.name.toString('hex')).toBe(FIXED_NAME);
    });

    it('answers the same bytes for the same data once a signature was verified', async () => {
        const derive = (
            commands: TpmCommands,
            handles: { keyHandle: number; verifierHandle: number }
        ) =>
            commands.startPolicySession(randomBytes(32)).then(async session => {
                await commands.policySigned(
                    session,
                    handles.verifierHandle,
                    POLICY_REF,
                    await signatureFor(session, POLICY_REF)
                );

                return commands.hmac(handles.keyHandle, session.handle, DATA);
            });

        const [first, second] = await withTpm(device, async commands => {
            const handles = await prepare(commands);

            return [await derive(commands, handles), await derive(commands, handles)];
        });

        expect(first).toHaveLength(32);
        expect(second).toEqual(first);
    });

    it('keeps no session loaded once the session has authorised a command', async () => {
        const refusal = await withTpm(device, async commands => {
            const { keyHandle, verifierHandle } = await prepare(commands);
            const session = await commands.startPolicySession(randomBytes(32));

            await commands.policySigned(
                session,
                verifierHandle,
                POLICY_REF,
                await signatureFor(session, POLICY_REF)
            );
            await commands.hmac(keyHandle, session.handle, DATA);

            return refusalOf(commands.flush(session.handle));
        });

        expect(refusal.is(TPM_REASON.handle)).toBe(true);
    });

    it('refuses a damaged signature', async () => {
        const refusal = await withTpm(device, async commands => {
            const { verifierHandle } = await prepare(commands);
            const session = await commands.startPolicySession(randomBytes(32));
            const signature = await signatureFor(session, POLICY_REF);

            signature.bytes[40] ^= 0x01;

            return refusalOf(commands.policySigned(session, verifierHandle, POLICY_REF, signature));
        });

        expect(refusal.is(TPM_REASON.signature)).toBe(true);
    });

    it('refuses a signature made for another session', async () => {
        const refusal = await withTpm(device, async commands => {
            const { verifierHandle } = await prepare(commands);
            const other = await commands.startPolicySession(randomBytes(32));
            const session = await commands.startPolicySession(randomBytes(32));
            const signature = await signatureFor(other, POLICY_REF);

            return refusalOf(commands.policySigned(session, verifierHandle, POLICY_REF, signature));
        });

        expect(refusal.is(TPM_REASON.signature)).toBe(true);
    });

    it('refuses the key to a session that verified no signature', async () => {
        const refusal = await withTpm(device, async commands => {
            const { keyHandle } = await prepare(commands);
            const session = await commands.startPolicySession(randomBytes(32));

            return refusalOf(commands.hmac(keyHandle, session.handle, DATA));
        });

        expect(refusal.is(TPM_REASON.policyFail)).toBe(true);
    });

    it('refuses the key to a signature over another policyRef', async () => {
        const otherRef = createHash('sha256').update('another-label').digest();
        const refusal = await withTpm(device, async commands => {
            const { keyHandle, verifierHandle } = await prepare(commands);
            const session = await commands.startPolicySession(randomBytes(32));

            await commands.policySigned(
                session,
                verifierHandle,
                otherRef,
                await signatureFor(session, otherRef)
            );

            return refusalOf(commands.hmac(keyHandle, session.handle, DATA));
        });

        expect(refusal.is(TPM_REASON.policyFail)).toBe(true);
    });

    it('refuses the key to the empty password', async () => {
        const refusal = await withTpm(device, async commands => {
            const { keyHandle } = await prepare(commands);

            return refusalOf(commands.hmac(keyHandle, PASSWORD_SESSION, DATA));
        });

        expect(refusal.isUnavailable).toBe(false);
    });

    it('refuses to load an object whose private area was changed', async () => {
        const refusal = await withTpm(device, async commands => {
            const publicArea = requirePublicArea(signer.publicKey);
            const policy = signedPolicyOf(nameOf(publicArea), POLICY_REF);
            const object = await commands.create(derivationKeyTemplate(policy));

            object.privateArea[object.privateArea.length - 1] ^= 0x01;

            return refusalOf(commands.load(object));
        });

        expect(refusal.is(TPM_REASON.integrity)).toBe(true);
    });

    it('refuses to load an object whose policy was changed', async () => {
        const refusal = await withTpm(device, async commands => {
            const publicArea = requirePublicArea(signer.publicKey);
            const policy = signedPolicyOf(nameOf(publicArea), POLICY_REF);
            const object = await commands.create(derivationKeyTemplate(policy));

            object.publicArea[12] ^= 0x01;

            return refusalOf(commands.load(object));
        });

        expect(refusal.is(TPM_REASON.integrity)).toBe(true);
    });

    it('refuses to create a key around a secret its maker supplies', async () => {
        const template = derivationKeyTemplate(Buffer.alloc(32, 9));
        const sensitive = new TpmWriter().u16(0).sized(Buffer.alloc(32, 0xaa)).bytes();
        const body = new TpmWriter()
            .u32(0x81000001)
            .u32(9)
            .u32(PASSWORD_SESSION)
            .u16(0)
            .u8(0)
            .u16(0)
            .sized(sensitive)
            .sized(template)
            .u16(0)
            .u32(0)
            .bytes();
        const command = new TpmWriter()
            .u16(0x8002)
            .u32(10 + body.length)
            .u32(0x153)
            .raw(body)
            .bytes();
        const context = device.openTpm();
        const reply = await device.submitTpmCommand(context, command);

        device.closeTpm(context);

        expect(
            new TpmError('TPM2_Create', reply.response.readUInt32BE(6)).is(TPM_REASON.attributes)
        ).toBe(true);
    });

    it('refuses a command on a context that was closed', async () => {
        const context = device.openTpm();

        device.closeTpm(context);

        const reply = await device.submitTpmCommand(
            context,
            Buffer.from('80010000000e0000017381000001', 'hex')
        );

        expect(reply.tbsResult).toBe(0x80284004);
    });
});

describe('withTpm', () => {
    it('closes the context when the operation fails', async () => {
        const device = createFakeTpm();

        await expect(withTpm(device, () => Promise.reject(new Error('stop')))).rejects.toThrow(
            'stop'
        );

        expect(device.openContextCount).toBe(0);
    });

    it('reports a machine without a TPM as unavailable', async () => {
        const device = createFakeTpm();

        device.remove();

        const refusal = await refusalOf(withTpm(device, commands => commands.hasStorageRootKey()));

        expect(refusal.isUnavailable).toBe(true);
    });

    it('fails, and does not answer false, when the TPM asks to retry', async () => {
        const device = createFakeTpm();

        device.answerRetry(0x173);

        const refusal = await refusalOf(withTpm(device, commands => commands.hasStorageRootKey()));

        expect(refusal.isTransient).toBe(true);
    });

    it('answers false for a TPM without a storage root key', async () => {
        const device = createFakeTpm();

        device.removeStorageRootKey();

        expect(await withTpm(device, commands => commands.hasStorageRootKey())).toBe(false);
    });
});
