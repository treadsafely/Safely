import { constants, generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import type { HelloSignResult } from '../../../../../src/main/plugins/windows-security';
import type { SignBytes } from '../../../../../src/main/store/windows/tpm/tpm-data-key';

type KeyPair = { privateKey: KeyObject; publicKey: KeyObject };

export interface SoftwareSigner {
    readonly publicKey: Buffer;
    readonly signedBytes: Buffer[];
    pkcs1: SignBytes;
    pss(saltLength: number): SignBytes;
    damaged: SignBytes;
}

// shared by every test of the run: a pair per test would cost more than the tests
const KEY_PAIRS: KeyPair[] = [];

export function softwareSigner(index: number): SoftwareSigner {
    KEY_PAIRS[index] ??= generateKeyPairSync('rsa', { modulusLength: 2048 });

    const { privateKey, publicKey } = KEY_PAIRS[index];
    const spki = publicKey.export({ format: 'der', type: 'spki' });
    const signedBytes: Buffer[] = [];

    const signWith = (options: { padding: number; saltLength?: number }): SignBytes => {
        return bytes => {
            signedBytes.push(bytes);

            return Promise.resolve({
                status: 'signed',
                signature: sign('sha256', bytes, { key: privateKey, ...options }),
                publicKey: spki
            });
        };
    };

    const pkcs1 = signWith({ padding: constants.RSA_PKCS1_PADDING });

    return {
        publicKey: spki,
        signedBytes,
        pkcs1,
        pss: saltLength => signWith({ padding: constants.RSA_PKCS1_PSS_PADDING, saltLength }),
        damaged: async bytes => {
            const signed = await pkcs1(bytes);

            if (signed.status === 'signed') {
                signed.signature[40] ^= 0x01;
            }

            return signed;
        }
    };
}

export const answering = (status: Exclude<HelloSignResult['status'], 'signed'>): SignBytes => {
    return () => Promise.resolve({ status });
};
