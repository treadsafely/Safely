import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import { z } from 'zod';

import { writeFileAtomic } from '../../utils/atomic-file';
import { isMissingFile } from '../../utils/missing-file';

const HEADER_VERSION = 1;
const CHALLENGE_LENGTH = 32;

const sHeader = z.object({
    version: z.literal(HEADER_VERSION),
    installId: z.string().regex(/^[0-9a-f]{32}$/),
    challenge: z.string().min(1),
    wrappedDataKey: z.string().min(1)
});

export type SealedHeader = z.infer<typeof sHeader>;

export type SealedHeaderDraft = Omit<SealedHeader, 'wrappedDataKey'>;

export type SealedHeaderRead =
    { kind: 'absent' } | { kind: 'unreadable' } | { kind: 'present'; header: SealedHeader };

export class SealedHeaderFile {
    constructor(private readonly filePath: string) {}

    public static draft(installId: string): SealedHeaderDraft {
        return {
            version: HEADER_VERSION,
            installId,
            challenge: randomBytes(CHALLENGE_LENGTH).toString('base64')
        };
    }

    // absent and unreadable are told apart: only the caller knows whether an absent header is a first run or a loss
    public async read(): Promise<SealedHeaderRead> {
        let raw: string;

        try {
            raw = await fs.readFile(this.filePath, 'utf8');
        } catch (error) {
            if (isMissingFile(error)) {
                return { kind: 'absent' };
            }

            throw error;
        }

        try {
            return { kind: 'present', header: sHeader.parse(JSON.parse(raw)) };
        } catch {
            return { kind: 'unreadable' };
        }
    }

    public write(header: SealedHeader): Promise<void> {
        return writeFileAtomic(this.filePath, JSON.stringify(header));
    }

    public remove(): Promise<void> {
        return fs.rm(this.filePath, { force: true });
    }
}
