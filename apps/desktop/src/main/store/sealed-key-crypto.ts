import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export const DATA_KEY_LENGTH = 32;

const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

export interface SealedHeaderDraft {
    version: number;
    installId: string;
    challenge: string;
}

export interface SealedHeader extends SealedHeaderDraft {
    wrappedDataKey: string;
}

export function deriveWrappingKey(
    signature: Buffer,
    draft: SealedHeaderDraft,
    keyInfo: string
): Buffer {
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

export function wrap(wrappingKey: Buffer, draft: SealedHeaderDraft, key: Buffer): string {
    const nonce = randomBytes(NONCE_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', wrappingKey, nonce);

    cipher.setAAD(associatedData(draft));

    const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);

    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]).toString('base64');
}

export function unwrap(wrappingKey: Buffer, header: SealedHeader): Buffer | null {
    const blob = Buffer.from(header.wrappedDataKey, 'base64');

    if (blob.length !== NONCE_LENGTH + DATA_KEY_LENGTH + TAG_LENGTH) {
        return null;
    }

    const decipher = createDecipheriv('aes-256-gcm', wrappingKey, blob.subarray(0, NONCE_LENGTH));

    decipher.setAAD(associatedData(header));
    decipher.setAuthTag(blob.subarray(blob.length - TAG_LENGTH));

    try {
        return Buffer.concat([
            decipher.update(blob.subarray(NONCE_LENGTH, blob.length - TAG_LENGTH)),
            decipher.final()
        ]);
    } catch {
        return null;
    }
}
