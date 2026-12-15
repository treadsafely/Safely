import { constants, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { FIXED_NAME, FIXED_POLICY, FIXED_PUBLIC_KEY } from './fixtures';
import {
    bytesToSign,
    nameOf,
    signedPolicyOf,
    tpmSignatureOf,
    verifyingKeyPublicArea
} from '../../../../../src/main/store/windows/tpm/signed-policy';

const spkiOf = (modulusLength: number): Buffer =>
    generateKeyPairSync('rsa', { modulusLength }).publicKey.export({ format: 'der', type: 'spki' });

describe('verifyingKeyPublicArea', () => {
    it('gives a known key the name it had when stores were sealed under it', () => {
        const publicArea = verifyingKeyPublicArea(FIXED_PUBLIC_KEY);

        expect(publicArea && nameOf(publicArea).toString('hex')).toBe(FIXED_NAME);
    });

    it('answers null for an RSA key shorter than 2048 bits', () => {
        expect(verifyingKeyPublicArea(spkiOf(1024))).toBeNull();
    });

    it('answers null for a key that is not RSA', () => {
        const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });

        expect(
            verifyingKeyPublicArea(ec.publicKey.export({ format: 'der', type: 'spki' }))
        ).toBeNull();
    });

    it('answers null for bytes that are not a key', () => {
        expect(verifyingKeyPublicArea(Buffer.from('junk'))).toBeNull();
    });
});

describe('signedPolicyOf', () => {
    it('gives a known key and policyRef the policy stores were sealed under', () => {
        const policy = signedPolicyOf(Buffer.from(FIXED_NAME, 'hex'), Buffer.alloc(32, 7));

        expect(policy.toString('hex')).toBe(FIXED_POLICY);
    });

    it('depends on the policyRef', () => {
        const name = Buffer.from(FIXED_NAME, 'hex');

        expect(signedPolicyOf(name, Buffer.alloc(32, 1))).not.toEqual(
            signedPolicyOf(name, Buffer.alloc(32, 2))
        );
    });
});

describe('bytesToSign', () => {
    it('is the nonce, a zero expiration and the policyRef', () => {
        const signed = bytesToSign(Buffer.alloc(32, 1), Buffer.alloc(32, 2));

        expect(signed.toString('hex')).toBe(`${'01'.repeat(32)}00000000${'02'.repeat(32)}`);
    });
});

describe('tpmSignatureOf', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const spki = rsa.publicKey.export({ format: 'der', type: 'spki' });
    const bytes = randomBytes(68);

    it('names a PKCS#1 v1.5 signature RSASSA', () => {
        const signature = sign('sha256', bytes, {
            key: rsa.privateKey,
            padding: constants.RSA_PKCS1_PADDING
        });

        expect(tpmSignatureOf(signature, spki, bytes)).toEqual({
            scheme: 'rsassa',
            bytes: signature
        });
    });

    it.each([0, 32, constants.RSA_PSS_SALTLEN_MAX_SIGN])(
        'names a PSS signature with salt length %i RSAPSS',
        saltLength => {
            const signature = sign('sha256', bytes, {
                key: rsa.privateKey,
                padding: constants.RSA_PKCS1_PSS_PADDING,
                saltLength
            });

            expect(tpmSignatureOf(signature, spki, bytes)?.scheme).toBe('rsapss');
        }
    );

    it('answers null for a signature over other bytes', () => {
        const signature = sign('sha256', randomBytes(68), {
            key: rsa.privateKey,
            padding: constants.RSA_PKCS1_PADDING
        });

        expect(tpmSignatureOf(signature, spki, bytes)).toBeNull();
    });

    it('answers null for a key that is not RSA', () => {
        const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const signature = sign('sha256', bytes, ec.privateKey);

        expect(
            tpmSignatureOf(signature, ec.publicKey.export({ format: 'der', type: 'spki' }), bytes)
        ).toBeNull();
    });
});
