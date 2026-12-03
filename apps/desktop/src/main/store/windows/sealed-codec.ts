import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import type { ScopedCodec } from '../json-store';
import { plainJsonCodec } from '../json-store';
import { SecretStoreError } from '../secret-store-error';
import type { SecretScope } from '../types';

const FORMAT_VERSION = 1;
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = 1 + NONCE_LENGTH;

export interface DataKeyHolder {
    getDataKey(): Buffer;
}

export class SealedCodec<Scope extends SecretScope> implements ScopedCodec<Scope> {
    constructor(
        private readonly session: DataKeyHolder,
        public readonly scope: Scope
    ) {}

    public encode(data: Map<string, string>): string {
        const nonce = randomBytes(NONCE_LENGTH);
        const cipher = createCipheriv('aes-256-gcm', this.session.getDataKey(), nonce);

        cipher.setAAD(this.associatedData());

        const ciphertext = Buffer.concat([
            cipher.update(plainJsonCodec.encode(data), 'utf8'),
            cipher.final()
        ]);

        return Buffer.concat([
            Buffer.from([FORMAT_VERSION]),
            nonce,
            ciphertext,
            cipher.getAuthTag()
        ]).toString('base64');
    }

    public decode(content: string): Map<string, string> {
        const key = this.session.getDataKey();

        if (content === '') {
            return new Map();
        }

        const blob = Buffer.from(content, 'base64');

        if (blob.length < HEADER_LENGTH + TAG_LENGTH || blob[0] !== FORMAT_VERSION) {
            throw new SecretStoreError('CORRUPT');
        }

        const nonce = blob.subarray(1, HEADER_LENGTH);
        const ciphertext = blob.subarray(HEADER_LENGTH, blob.length - TAG_LENGTH);
        const tag = blob.subarray(blob.length - TAG_LENGTH);
        const decipher = createDecipheriv('aes-256-gcm', key, nonce);

        decipher.setAAD(this.associatedData());
        decipher.setAuthTag(tag);

        const part = decipher.update(ciphertext);

        try {
            const plaintext = Buffer.concat([part, decipher.final()]);

            try {
                return plainJsonCodec.decode(plaintext.toString('utf8'));
            } finally {
                plaintext.fill(0);
            }
        } catch (cause) {
            throw new SecretStoreError('CORRUPT', { cause });
        } finally {
            part.fill(0);
        }
    }

    private associatedData(): Buffer {
        return Buffer.from(`${this.scope}\u0000${FORMAT_VERSION}`, 'utf8');
    }
}
