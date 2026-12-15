import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createFakeTpm } from './fake-tpm';
import { TPM_DEVICES } from './tpm-devices';
import type { WindowsTpm } from '../../../../../src/main/plugins/windows-security';
import { checkSignedPolicy } from '../../../../../src/main/store/windows/tpm/signed-policy-check';
import { withTpm } from '../../../../../src/main/store/windows/tpm/tpm-commands';

describe.each(TPM_DEVICES)('checkSignedPolicy on $name', ({ connect }) => {
    let device: WindowsTpm;
    let disconnect: () => Promise<void>;

    beforeAll(async () => {
        ({ device, disconnect } = await connect());
    });

    afterAll(() => disconnect());

    it('passes', async () => {
        expect(await withTpm(device, checkSignedPolicy)).toEqual({ isSupported: true });
    });
});

describe('checkSignedPolicy', () => {
    it('fails for a TPM that does not verify PSS signatures', async () => {
        const device = createFakeTpm();

        device.refusePss();

        expect(await withTpm(device, checkSignedPolicy)).toMatchObject({ isSupported: false });
    });

    it('fails for a TPM without a storage root key', async () => {
        const device = createFakeTpm();

        device.removeStorageRootKey();

        expect(await withTpm(device, checkSignedPolicy)).toMatchObject({ isSupported: false });
    });

    it('throws, and calls no TPM unsupported, when the TPM asks to retry', async () => {
        const device = createFakeTpm();

        device.answerRetry(0x155);

        await expect(withTpm(device, checkSignedPolicy)).rejects.toMatchObject({
            isTransient: true
        });
    });

    it('fails when Windows blocks a command', async () => {
        const device = createFakeTpm();

        device.block(0x160);

        expect(await withTpm(device, checkSignedPolicy)).toMatchObject({ isSupported: false });
    });
});
