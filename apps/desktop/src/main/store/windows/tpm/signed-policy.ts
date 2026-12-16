import { constants, createHash, createPublicKey, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

import { TPM_CC_POLICY_SIGNED } from './tpm-commands';
import type { TpmSignature } from './tpm-commands';
import { TpmWriter } from './tpm-wire';

const ALG_RSA = 0x0001;
const ALG_SHA256 = 0x000b;
const ALG_NULL = 0x0010;

/* sign | userWithAuth: a key that only verifies, with no scheme of its own so the signature names it */
const VERIFYING_KEY_ATTRIBUTES = 0x00040040;

const MIN_RSA_MODULUS_BITS = 2048;
const DEFAULT_EXPONENT = 65537;

const DIGEST_LENGTH = 32;

export const digestOf = (...parts: Buffer[]): Buffer =>
    createHash('sha256').update(Buffer.concat(parts)).digest();

function rsaKeyOf(spki: Buffer): KeyObject | null {
    try {
        const key = createPublicKey({ key: spki, format: 'der', type: 'spki' });
        const bits = key.asymmetricKeyDetails?.modulusLength ?? 0;

        return key.asymmetricKeyType === 'rsa' && bits >= MIN_RSA_MODULUS_BITS ? key : null;
    } catch {
        return null;
    }
}

// null unless the key is RSA of 2048 bits or more; these bytes are what the key's Name is computed from
export function verifyingKeyPublicArea(spki: Buffer): Buffer | null {
    const key = rsaKeyOf(spki);
    const jwk = key?.export({ format: 'jwk' });

    if (!key || !jwk?.n || !jwk.e) {
        return null;
    }

    const modulus = Buffer.from(jwk.n, 'base64url');
    const exponentBytes = Buffer.from(jwk.e, 'base64url');
    const exponent = exponentBytes.readUIntBE(0, exponentBytes.length);

    /* the TPM writes its default exponent as zero, and the Name follows that encoding */
    return new TpmWriter()
        .u16(ALG_RSA)
        .u16(ALG_SHA256)
        .u32(VERIFYING_KEY_ATTRIBUTES)
        .u16(0)
        .u16(ALG_NULL)
        .u16(ALG_NULL)
        .u16(modulus.length * 8)
        .u32(exponent === DEFAULT_EXPONENT ? 0 : exponent)
        .sized(modulus)
        .bytes();
}

export const nameOf = (publicArea: Buffer): Buffer =>
    Buffer.concat([new TpmWriter().u16(ALG_SHA256).bytes(), digestOf(publicArea)]);

// TPM 2.0 Library, Part 3, TPM2_PolicySigned: the digest of a session that saw a signature of that key over that policyRef
export function signedPolicyOf(keyName: Buffer, policyRef: Buffer): Buffer {
    const command = new TpmWriter().u32(TPM_CC_POLICY_SIGNED).bytes();

    return digestOf(digestOf(Buffer.alloc(DIGEST_LENGTH), command, keyName), policyRef);
}

// what the TPM expects signed: its nonce, no expiration, no command binding, then policyRef
export const bytesToSign = (nonce: Buffer, policyRef: Buffer): Buffer =>
    Buffer.concat([nonce, Buffer.alloc(4), policyRef]);

// null when the signature is neither scheme: the TPM is told which one it is, it does not guess
export function tpmSignatureOf(
    signature: Buffer,
    spki: Buffer,
    signedBytes: Buffer
): TpmSignature | null {
    const key = rsaKeyOf(spki);

    if (!key) {
        return null;
    }

    try {
        if (
            verify('sha256', signedBytes, { key, padding: constants.RSA_PKCS1_PADDING }, signature)
        ) {
            return { scheme: 'rsassa', bytes: signature };
        }

        const pss = {
            key,
            padding: constants.RSA_PKCS1_PSS_PADDING,
            saltLength: constants.RSA_PSS_SALTLEN_AUTO
        };

        return verify('sha256', signedBytes, pss, signature)
            ? { scheme: 'rsapss', bytes: signature }
            : null;
    } catch {
        return null;
    }
}
