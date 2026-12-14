import { constants, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { SealedHeaderFile } from '../../../../src/main/store/windows/sealed-header-file';
import { openDataKey, sealNewDataKey } from '../../../../src/main/store/windows/sealed-key-crypto';

const KEY_INFO = 'test-key-info';

const spkiOf = (publicKey: KeyObject): Buffer => publicKey.export({ format: 'der', type: 'spki' });

describe('sealNewDataKey', () => {
    const draft = SealedHeaderFile.draft('install');
    const challenge = Buffer.from(draft.challenge, 'base64');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });

    const pkcs1Signature = (): Buffer =>
        sign('sha256', challenge, { key: rsa.privateKey, padding: constants.RSA_PKCS1_PADDING });

    it('seals a data key that the same signature opens again', () => {
        const sealed = sealNewDataKey(pkcs1Signature(), spkiOf(rsa.publicKey), draft, KEY_INFO);

        expect(sealed).not.toBeNull();
        expect(sealed && openDataKey(pkcs1Signature(), sealed.header, KEY_INFO)).toEqual(
            sealed?.key
        );
    });

    it('answers null for a PSS signature', () => {
        const signature = sign('sha256', challenge, {
            key: rsa.privateKey,
            padding: constants.RSA_PKCS1_PSS_PADDING
        });

        expect(sealNewDataKey(signature, spkiOf(rsa.publicKey), draft, KEY_INFO)).toBeNull();
    });

    it('answers null for a key that is not RSA', () => {
        const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        const signature = sign('sha256', challenge, ec.privateKey);

        expect(sealNewDataKey(signature, spkiOf(ec.publicKey), draft, KEY_INFO)).toBeNull();
    });

    it('answers null for an RSA key shorter than 2048 bits', () => {
        const short = generateKeyPairSync('rsa', { modulusLength: 1024 });
        const signature = sign('sha256', challenge, {
            key: short.privateKey,
            padding: constants.RSA_PKCS1_PADDING
        });

        expect(sealNewDataKey(signature, spkiOf(short.publicKey), draft, KEY_INFO)).toBeNull();
    });

    it('answers null for a public key that does not parse', () => {
        expect(sealNewDataKey(pkcs1Signature(), Buffer.from('junk'), draft, KEY_INFO)).toBeNull();
    });

    it('answers null for a signature over another challenge', () => {
        const signature = sign('sha256', randomBytes(32), {
            key: rsa.privateKey,
            padding: constants.RSA_PKCS1_PADDING
        });

        expect(sealNewDataKey(signature, spkiOf(rsa.publicKey), draft, KEY_INFO)).toBeNull();
    });

    it('answers null for a signature made by another key', () => {
        const other = generateKeyPairSync('rsa', { modulusLength: 2048 });

        expect(
            sealNewDataKey(pkcs1Signature(), spkiOf(other.publicKey), draft, KEY_INFO)
        ).toBeNull();
    });

    it('wipes the signature whether it seals or not', () => {
        const sealing = pkcs1Signature();
        const refused = pkcs1Signature();

        sealNewDataKey(sealing, spkiOf(rsa.publicKey), draft, KEY_INFO);
        sealNewDataKey(refused, Buffer.from('junk'), draft, KEY_INFO);

        expect(sealing.every(byte => byte === 0)).toBe(true);
        expect(refused.every(byte => byte === 0)).toBe(true);
    });
});
