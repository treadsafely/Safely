import { constants, createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFakeTpm } from './fake-tpm';
import { answering, softwareSigner } from './software-signer';
import { TPM_DEVICES } from './tpm-devices';
import type { WindowsTpm } from '../../../../../src/main/plugins/windows-security';
import { TpmCommands } from '../../../../../src/main/store/windows/tpm/tpm-commands';
import type { TpmObject } from '../../../../../src/main/store/windows/tpm/tpm-commands';
import { TpmDataKey } from '../../../../../src/main/store/windows/tpm/tpm-data-key';
import type {
    DataKeyCreation,
    DataKeyOpening,
    SignBytes
} from '../../../../../src/main/store/windows/tpm/tpm-data-key';
import { TpmError } from '../../../../../src/main/store/windows/tpm/tpm-error';

const LABEL = Buffer.from('test-label');
const OTHER_LABEL = Buffer.from('another-label');
const CC_CREATE = 0x153;

const signer = softwareSigner(0);
const otherSigner = softwareSigner(1);

async function createWith(
    device: WindowsTpm,
    sign: SignBytes,
    label = LABEL
): Promise<DataKeyCreation> {
    using commands = TpmCommands.open(device);

    return await new TpmDataKey(commands, label).create(sign);
}

async function openWith(
    device: WindowsTpm,
    object: TpmObject,
    sign: SignBytes,
    label = LABEL
): Promise<DataKeyOpening> {
    using commands = TpmCommands.open(device);

    return await new TpmDataKey(commands, label).open(object, sign);
}

async function created(
    device: WindowsTpm,
    label = LABEL
): Promise<Extract<DataKeyCreation, { status: 'created' }>> {
    const creation = await createWith(device, signer.pkcs1, label);

    if (creation.status !== 'created') {
        throw new Error(`The key was ${creation.status}`);
    }

    return creation;
}

describe.each(TPM_DEVICES)('TpmDataKey on $name', ({ connect }) => {
    let device: WindowsTpm;
    let disconnect: () => Promise<void>;

    beforeAll(async () => {
        ({ device, disconnect } = await connect());
    });

    afterAll(() => disconnect());

    it('opens the key it created', async () => {
        const { key, object } = await created(device);

        expect(key).toHaveLength(32);
        expect(await openWith(device, object, signer.pkcs1)).toEqual({ status: 'opened', key });
    });

    it.each([0, 32, constants.RSA_PSS_SALTLEN_MAX_SIGN])(
        'opens under a PSS signature with salt length %i a key created under PKCS#1',
        async saltLength => {
            const { key, object } = await created(device);

            expect(await openWith(device, object, signer.pss(saltLength))).toEqual({
                status: 'opened',
                key
            });
        }
    );

    it('opens under PKCS#1 a key created under a PSS signature', async () => {
        const creation = await createWith(device, signer.pss(32));
        const object = creation.status === 'created' ? creation.object : null;

        expect(object && (await openWith(device, object, signer.pkcs1))).toEqual({
            status: 'opened',
            key: creation.status === 'created' ? creation.key : null
        });
    });

    it('creates a different key every time', async () => {
        expect((await created(device)).key).not.toEqual((await created(device)).key);
    });

    it('asks for a signature over the TPM nonce and the hash of the label', async () => {
        const { object } = await created(device);

        await openWith(device, object, signer.pkcs1);

        const [creation, opening] = signer.signedBytes.slice(-2);
        const tail = Buffer.concat([Buffer.alloc(4), createHash('sha256').update(LABEL).digest()]);

        expect(creation).toHaveLength(68);
        expect(creation.subarray(32)).toEqual(tail);
        expect(opening.subarray(32)).toEqual(tail);
        expect(opening.subarray(0, 32)).not.toEqual(creation.subarray(0, 32));
    });

    it('answers mismatch for a signature of another key', async () => {
        const { object } = await created(device);

        expect(await openWith(device, object, otherSigner.pkcs1)).toEqual({ status: 'mismatch' });
    });

    it('answers mismatch for an object created under another label', async () => {
        const { object } = await created(device, OTHER_LABEL);

        expect(await openWith(device, object, signer.pkcs1)).toEqual({ status: 'mismatch' });
    });

    it('answers mismatch for an object whose private area was changed', async () => {
        const { object } = await created(device);

        object.privateArea[object.privateArea.length - 1] ^= 0x01;

        expect(await openWith(device, object, signer.pkcs1)).toEqual({ status: 'mismatch' });
    });

    it('answers mismatch, without a prompt, for an object that is not the template', async () => {
        const { object } = await created(device);
        const promptCount = signer.signedBytes.length;

        object.publicArea[7] |= 0x40;

        expect(await openWith(device, object, signer.pkcs1)).toEqual({ status: 'mismatch' });
        expect(signer.signedBytes).toHaveLength(promptCount);
    });

    it.each(['cancelled', 'notFound', 'failed'] as const)(
        'answers %s when that is what the signing answered',
        async status => {
            const { object } = await created(device);

            expect(await createWith(device, answering(status))).toEqual({ status });
            expect(await openWith(device, object, answering(status))).toEqual({ status });
        }
    );

    it('fails, and names no mismatch, when the public key did not come with the signature', async () => {
        const { object } = await created(device);
        const withoutKey: SignBytes = async bytes => {
            const signed = await signer.pkcs1(bytes);

            return signed.status === 'signed' ? { ...signed, publicKey: Buffer.alloc(0) } : signed;
        };

        await expect(openWith(device, object, withoutKey)).rejects.toThrow('public key');
        await expect(createWith(device, withoutKey)).resolves.toEqual({ status: 'unsupported' });
    });

    it('fails, and names no mismatch, when the signature does not verify', async () => {
        const { object } = await created(device);

        await expect(openWith(device, object, signer.damaged)).rejects.toThrow();
        await expect(createWith(device, signer.damaged)).resolves.toEqual({
            status: 'unsupported'
        });
    });
});

describe('TpmDataKey on a machine it cannot use', () => {
    it('answers unsupported without a prompt when there is no storage root key', async () => {
        const device = createFakeTpm();
        const promptCount = signer.signedBytes.length;

        device.removeStorageRootKey();

        expect(await createWith(device, signer.pkcs1)).toEqual({ status: 'unsupported' });
        expect(signer.signedBytes).toHaveLength(promptCount);
    });

    it('answers unsupported when there is no TPM', async () => {
        const device = createFakeTpm();

        device.remove();

        expect(await createWith(device, signer.pkcs1)).toEqual({ status: 'unsupported' });
    });

    it('answers unsupported when Windows blocks a command', async () => {
        const device = createFakeTpm();

        device.block(CC_CREATE);

        expect(await createWith(device, signer.pkcs1)).toEqual({ status: 'unsupported' });
    });

    it('answers mismatch for an object of another TPM', async () => {
        const { object } = await created(createFakeTpm());

        expect(await openWith(createFakeTpm(), object, signer.pkcs1)).toEqual({
            status: 'mismatch'
        });
    });

    it('fails, and names no mismatch, when the TPM is gone at opening', async () => {
        const device = createFakeTpm();
        const { object } = await created(device);

        device.remove();

        await expect(openWith(device, object, signer.pkcs1)).rejects.toBeInstanceOf(TpmError);
    });
});
