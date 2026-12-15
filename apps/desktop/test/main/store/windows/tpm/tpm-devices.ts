import { createFakeTpm } from './fake-tpm';
import { connectSwtpm } from './swtpm-device';
import type { WindowsTpm } from '../../../../../src/main/plugins/windows-security';

export interface TpmUnderTest {
    name: string;
    connect: () => Promise<{ device: WindowsTpm; disconnect: () => Promise<void> }>;
}

const swtpmAddress = process.env.SAFELY_SWTPM;

const model: TpmUnderTest = {
    name: 'the model',
    connect: () => Promise.resolve({ device: createFakeTpm(), disconnect: () => Promise.resolve() })
};

const swtpm = (address: string): TpmUnderTest => ({
    name: 'swtpm',
    connect: async () => {
        const device = await connectSwtpm(address);

        return { device, disconnect: () => device.disconnect() };
    }
});

// SAFELY_SWTPM=host:port adds a real TPM 2.0 implementation: what holds for the model then holds for it too
export const TPM_DEVICES: TpmUnderTest[] = swtpmAddress ? [model, swtpm(swtpmAddress)] : [model];
