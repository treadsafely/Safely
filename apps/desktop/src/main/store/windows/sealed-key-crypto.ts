import {
    constants,
    createCipheriv,
    createDecipheriv,
    createPublicKey,
    hkdfSync,
    randomBytes,
    verify
} from 'node:crypto';

import type { SealedHeader, SealedHeaderDraft } from './sealed-header-file';

export interface SealedDataKey {
    key: Buffer;
    header: SealedHeader;
}

const DATA_KEY_LENGTH = 32;

const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

const MIN_RSA_MODULUS_BITS = 2048;

function deriveWrappingKey(signature: Buffer, draft: SealedHeaderDraft, keyInfo: string): Buffer {
    return Buffer.from(
        hkdfSync(
            'sha256',
            signature,
            Buffer.from(draft.challenge, 'base64'),
            keyInfo,
            DATA_KEY_LENGTH
        )
    );
}

const associatedData = (draft: SealedHeaderDraft): Buffer =>
    Buffer.from(`${draft.version}\u0000${draft.installId}\u0000${draft.challenge}`, 'utf8');

function wrap(wrappingKey: Buffer, draft: SealedHeaderDraft, key: Buffer): string {
    const nonce = randomBytes(NONCE_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', wrappingKey, nonce);

    cipher.setAAD(associatedData(draft));

    const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);

    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
}

function unwrap(wrappingKey: Buffer, header: SealedHeader): Buffer | null {
    const blob = Buffer.from(header.wrappedDataKey, 'base64');

    if (blob.length !== NONCE_LENGTH + DATA_KEY_LENGTH + TAG_LENGTH) {
        return null;
    }

    const decipher = createDecipheriv('aes-256-gcm', wrappingKey, blob.subarray(0, NONCE_LENGTH));

    decipher.setAAD(associatedData(header));
    decipher.setAuthTag(blob.subarray(blob.length - TAG_LENGTH));

    const part = decipher.update(blob.subarray(NONCE_LENGTH, blob.length - TAG_LENGTH));

    try {
        return Buffer.concat([part, decipher.final()]);
    } catch {
        return null;
    } finally {
        part.fill(0);
    }
}

function isPkcs1Sha256Signature(signature: Buffer, challenge: Buffer, publicKey: Buffer): boolean {
    try {
        const key = createPublicKey({ key: publicKey, format: 'der', type: 'spki' });

        return (
            key.asymmetricKeyType === 'rsa' &&
            (key.asymmetricKeyDetails?.modulusLength ?? 0) >= MIN_RSA_MODULUS_BITS &&
            verify('sha256', challenge, { key, padding: constants.RSA_PKCS1_PADDING }, signature)
        );
    } catch {
        return false;
    }
}

export function openDataKey(
    signature: Buffer,
    header: SealedHeader,
    keyInfo: string
): Buffer | null {
    const wrappingKey = deriveWrappingKey(signature, header, keyInfo);

    try {
        return unwrap(wrappingKey, header);
    } finally {
        wrappingKey.fill(0);
        signature.fill(0);
    }
}

// null unless the signature verifies as RSASSA-PKCS1-v1_5 with SHA-256 under an RSA key of 2048 bits or more
export function sealNewDataKey(
    signature: Buffer,
    publicKey: Buffer,
    draft: SealedHeaderDraft,
    keyInfo: string
): SealedDataKey | null {
    try {
        if (!isPkcs1Sha256Signature(signature, Buffer.from(draft.challenge, 'base64'), publicKey)) {
            return null;
        }

        const wrappingKey = deriveWrappingKey(signature, draft, keyInfo);

        try {
            const key = randomBytes(DATA_KEY_LENGTH);

            return { key, header: { ...draft, wrappedDataKey: wrap(wrappingKey, draft, key) } };
        } finally {
            wrappingKey.fill(0);
        }
    } finally {
        signature.fill(0);
    }
}
