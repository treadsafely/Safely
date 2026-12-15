import { Decipheriv } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Logger } from '@safely/sync';

import type { FakeHello } from './fake-hello';
import { createFakeHello } from './fake-hello';
import { fakeWindowsSecurityOf } from './fake-windows-security';
import type { FakeTpm } from './tpm/fake-tpm';
import { createFakeTpm } from './tpm/fake-tpm';
import {
    credentialNameOf,
    HelloSealedKey
} from '../../../../src/main/store/windows/hello-sealed-key';
import { SealedBackend } from '../../../../src/main/store/windows/sealed-backend';

const ENCRYPTED_HEADER_FILE = 'sealed-encrypted-key.json';
const SECURE_ENCRYPTED_HEADER_FILE = 'sealed-secure-encrypted-key.json';
const ENCRYPTED_FILE = 'sealed-encrypted.json';
const SECURE_ENCRYPTED_FILE = 'sealed-secure-encrypted.json';

const warn = vi.fn();
const error = vi.fn();
const logger = { warn, info: vi.fn(), error } as unknown as Logger;

type Header = { version: number; installId: string; privateArea: string; publicArea: string };

describe('SealedBackend', () => {
    let directory: string;
    let hello: FakeHello;
    let tpm: FakeTpm;
    let backend: SealedBackend;

    const readHeader = async (): Promise<Header> =>
        JSON.parse(
            await fs.readFile(path.join(directory, ENCRYPTED_HEADER_FILE), 'utf8')
        ) as Header;

    const writeHeader = (header: Header): Promise<void> =>
        fs.writeFile(path.join(directory, ENCRYPTED_HEADER_FILE), JSON.stringify(header));

    const reopen = (): SealedBackend =>
        new SealedBackend(fakeWindowsSecurityOf(hello, tpm), directory, logger);

    beforeEach(async () => {
        directory = await fs.mkdtemp(path.join(os.tmpdir(), 'safely-sealed-'));
        hello = createFakeHello();
        tpm = createFakeTpm();
        backend = reopen();
        vi.clearAllMocks();
    });

    afterEach(async () => {
        await fs.rm(directory, { recursive: true, force: true });
    });

    it('creates the credential and the header on the first open, after a prompt', async () => {
        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: false
        });

        const header = await readHeader();

        expect(header.version).toBe(1);
        expect(tpm.openContextCount).toBe(0);
        expect(hello.signCalls).toEqual([
            { credentialName: credentialNameOf(header.installId), mode: 'create' }
        ]);
    });

    it('opens the existing credential on the next launch and reads what was written', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2');
        await backend.openSecureEncrypted(null, true);
        await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');

        const next = reopen();

        await expect(next.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: false
        });
        expect(hello.signCalls.at(-1)?.mode).toBe('open');
        expect(await next.encryptedStore.get('sync/sync_key')).toBe('a1b2');

        await expect(next.openSecureEncrypted(null, false)).resolves.toEqual({ state: 'opened' });
        expect(await next.secureEncryptedStore.get('sync/master_key')).toBe('c3d4');
    });

    it('answers opened without a prompt once the key is open', async () => {
        await backend.openEncrypted(null);

        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: false,
            hasKeyWarning: false
        });
        expect(hello.signCalls).toHaveLength(1);
    });

    it('answers opened with the key warning on a software key, only in the call that creates the store', async () => {
        const readKeyBacking = vi.spyOn(hello, 'readKeyBacking');

        hello.setKeyBacking('software');

        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: true
        });
        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: false,
            hasKeyWarning: false
        });
        await expect(reopen().openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: false
        });
        expect(readKeyBacking).toHaveBeenCalledTimes(1);
    });

    it('answers opened with the key warning when the key backing is unknown', async () => {
        hello.setKeyBacking('unknown');

        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: true
        });
    });

    it('answers opened with the key warning and keeps the store when the key backing cannot be read', async () => {
        vi.spyOn(hello, 'readKeyBacking').mockRejectedValue(new Error('readKeyBacking failed'));

        await expect(backend.openEncrypted(null)).resolves.toEqual({
            state: 'opened',
            isPresenceVerified: true,
            hasKeyWarning: true
        });
        expect(hello.credentials.size).toBe(1);
        await expect(backend.areSecretStoresInitialised()).resolves.toBe(true);
    });

    it('opens after Windows Hello moves from PKCS1-v1_5 to PSS', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2');
        hello.signWithPss();

        const next = reopen();

        await expect(next.openEncrypted(null)).resolves.toMatchObject({ state: 'opened' });
        expect(await next.encryptedStore.get('sync/sync_key')).toBe('a1b2');
    });

    it('creates the store when Windows Hello signs with PSS', async () => {
        hello.signWithPss();

        await expect(backend.openEncrypted(null)).resolves.toMatchObject({ state: 'opened' });
        await expect(reopen().openEncrypted(null)).resolves.toMatchObject({ state: 'opened' });
    });

    it('answers unsupported without a prompt when the TPM does not verify one of the schemes', async () => {
        tpm.refusePss();

        await expect(backend.openEncrypted(null)).resolves.toEqual({ state: 'unsupported' });
        expect(hello.signCalls).toHaveLength(0);
        expect(await fs.readdir(directory)).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('the TPM cannot seal the store'));
    });

    it.each([
        ['there is no TPM', (): void => tpm.remove()],
        ['the TPM has no storage root key', (): void => tpm.removeStorageRootKey()],
        ['Windows blocks a command', (): void => tpm.block(0x160)]
    ])('answers unsupported without a prompt when %s', async (_name, arrange) => {
        arrange();

        await expect(backend.openEncrypted(null)).resolves.toEqual({ state: 'unsupported' });
        expect(hello.signCalls).toHaveLength(0);
        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('answers failed, not unsupported, and keeps no credential when the TPM asks to retry at creation', async () => {
        tpm.answerRetry(0x153);

        await expect(backend.openEncrypted(null)).resolves.toEqual({ state: 'failed' });
        expect(hello.credentials.size).toBe(0);
        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('answers failed, not mismatch, when the TPM does not answer at an opening', async () => {
        await backend.openEncrypted(null);
        tpm.remove();

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'failed' });
        expect(error).toHaveBeenCalledOnce();
    });

    it('answers failed, not mismatch, when Windows blocks a command at an opening', async () => {
        await backend.openEncrypted(null);
        tpm.block(0x157);

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'failed' });
    });

    it('answers mismatch without a prompt for a header of another TPM', async () => {
        await backend.openEncrypted(null);
        tpm = createFakeTpm();

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'mismatch' });
        expect(hello.signCalls).toHaveLength(1);
    });

    it('closes every TPM context, whatever the outcome', async () => {
        await backend.openEncrypted(null);
        hello.answerWith('cancelled');
        await reopen().openEncrypted(null);
        hello.answerWith(null);
        hello.rotateKey();
        await reopen().openEncrypted(null);

        expect(tpm.openContextCount).toBe(0);
    });

    it('raises one prompt for concurrent open calls', async () => {
        const outcomes = await Promise.all([
            backend.openEncrypted(null),
            backend.openEncrypted(null)
        ]);

        expect(outcomes.map(outcome => outcome.state)).toEqual(['opened', 'opened']);
        expect(hello.signCalls).toHaveLength(1);
    });

    it('refuses every store operation while locked and creates no header', async () => {
        await expect(backend.encryptedStore.get('sync/sync_key')).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });
        await expect(backend.encryptedStore.set('sync/sync_key', 'x')).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });
        await expect(backend.secureEncryptedStore.clear()).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });
        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('writes nothing readable to disk', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2c3d4');

        const content = await fs.readFile(path.join(directory, ENCRYPTED_FILE), 'utf8');

        expect(content).not.toContain('sync_key');
        expect(content).not.toContain('a1b2c3d4');
    });

    it('keeps the scopes apart', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('shared', 'encrypted');
        await backend.openSecureEncrypted(null, true);
        await backend.secureEncryptedStore.set('shared', 'secure');
        await backend.encryptedStore.clear();

        expect(await backend.encryptedStore.get('shared')).toBeNull();
        expect(await backend.secureEncryptedStore.get('shared')).toBe('secure');
    });

    it('reports a scope file moved under the other scope as corrupt', async () => {
        await backend.openEncrypted(null);
        await backend.openSecureEncrypted(null, true);
        await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');

        await fs.copyFile(
            path.join(directory, SECURE_ENCRYPTED_FILE),
            path.join(directory, ENCRYPTED_FILE)
        );

        const next = reopen();

        await next.openEncrypted(null);
        await expect(next.encryptedStore.get('sync/master_key')).rejects.toMatchObject({
            code: 'CORRUPT'
        });
    });

    it('reports a tampered scope file as corrupt, never as empty', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2');

        const file = path.join(directory, ENCRYPTED_FILE);
        const blob = Buffer.from(await fs.readFile(file, 'utf8'), 'base64');

        blob[20] ^= 0x01;
        await fs.writeFile(file, blob.toString('base64'));

        const next = reopen();

        await next.openEncrypted(null);
        await expect(next.encryptedStore.get('sync/sync_key')).rejects.toMatchObject({
            code: 'CORRUPT'
        });
    });

    it('answers mismatch when the credential signs differently', async () => {
        await backend.openEncrypted(null);
        hello.rotateKey();

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'mismatch' });
        expect(warn).toHaveBeenCalledOnce();
    });

    it('answers mismatch when a header field was edited', async () => {
        await backend.openEncrypted(null);

        const header = await readHeader();

        await writeHeader({ ...header, installId: 'f'.repeat(32) });
        hello.credentials.add(credentialNameOf('f'.repeat(32)));

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'mismatch' });
    });

    it('answers lost when the credential is gone but the header remains', async () => {
        await backend.openEncrypted(null);
        hello.credentials.clear();

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'lost' });
    });

    it('answers lost when the header is missing while a scope file exists', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2');
        await fs.rm(path.join(directory, ENCRYPTED_HEADER_FILE));

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'lost' });
        expect(hello.signCalls).toHaveLength(1);
    });

    it('answers failed, not lost, when the header cannot be read for another reason', async () => {
        await fs.mkdir(path.join(directory, ENCRYPTED_HEADER_FILE));

        await expect(backend.openEncrypted(null)).resolves.toEqual({ state: 'failed' });
        expect(hello.signCalls).toHaveLength(0);
        expect(error).toHaveBeenCalledOnce();
    });

    it('answers lost when the header cannot be parsed', async () => {
        await backend.openEncrypted(null);
        await fs.writeFile(path.join(directory, ENCRYPTED_HEADER_FILE), '{"version":');

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'lost' });
    });

    it('answers unsupported without a prompt when Windows Hello is not set up', async () => {
        hello.setSupported(false);

        await expect(backend.openEncrypted(null)).resolves.toEqual({ state: 'unsupported' });
        expect(hello.signCalls).toHaveLength(0);
        expect(await fs.readdir(directory)).toEqual([]);
    });

    it.each(['unsupported', 'cancelled', 'failed'] as const)(
        'passes a %s answer from the prompt through, writes no header and keeps no credential',
        async answer => {
            hello.answerWith(answer);

            await expect(backend.openEncrypted(null)).resolves.toEqual({ state: answer });
            expect(await fs.readdir(directory)).toEqual([]);
            expect(hello.credentials.size).toBe(0);
        }
    );

    it('opens on a retry after a cancelled prompt with one credential, not two', async () => {
        hello.answerWith('cancelled');
        await backend.openEncrypted(null);
        hello.answerWith(null);

        await expect(backend.openEncrypted(null)).resolves.toMatchObject({ state: 'opened' });
        expect([...hello.credentials]).toEqual([credentialNameOf((await readHeader()).installId)]);
    });

    it('refuses a header of an unknown version instead of starting over', async () => {
        await backend.openEncrypted(null);

        const header = await readHeader();

        await writeHeader({ ...header, version: 2 });

        await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'lost' });
        expect(hello.signCalls).toHaveLength(1);
    });

    it('erases the files and the credential, and the next open starts over', async () => {
        await backend.openEncrypted(null);
        await backend.encryptedStore.set('sync/sync_key', 'a1b2');
        await backend.openSecureEncrypted(null, true);
        await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');

        const { installId } = await readHeader();

        await backend.eraseSecretStores();

        expect(await fs.readdir(directory)).toEqual([]);
        await expect(backend.secureEncryptedStore.get('sync/master_key')).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });
        expect(hello.credentials.has(credentialNameOf(installId))).toBe(false);
        await expect(backend.encryptedStore.get('sync/sync_key')).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });

        await expect(backend.openEncrypted(null)).resolves.toMatchObject({ state: 'opened' });
        expect((await readHeader()).installId).not.toBe(installId);
        expect(await backend.encryptedStore.get('sync/sync_key')).toBeNull();
    });

    it('fails a write queued before erase instead of recreating the scope file', async () => {
        await backend.openEncrypted(null);

        const write = expect(
            backend.encryptedStore.set('sync/sync_key', 'a1b2')
        ).rejects.toMatchObject({
            code: 'UNAVAILABLE'
        });

        await backend.eraseSecretStores();
        await write;

        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('erases while locked, which is what the lost state needs', async () => {
        await backend.openEncrypted(null);
        hello.credentials.clear();

        const locked = reopen();

        await expect(locked.openEncrypted(null)).resolves.toEqual({ state: 'lost' });
        await locked.eraseSecretStores();

        expect(await fs.readdir(directory)).toEqual([]);
    });

    it('logs no key material when an open fails', async () => {
        await backend.openEncrypted(null);
        hello.rotateKey();
        await reopen().openEncrypted(null);

        const logged = JSON.stringify(warn.mock.calls);

        expect(logged).not.toMatch(/\[\d+(,\d+){8,}\]/);
        expect(logged).not.toMatch(/[0-9a-f]{32}/);
    });

    describe('the secure scope', () => {
        const secureEncryptedOpenCalls = (): number =>
            hello.signCalls.filter(call => call.mode === 'open').length;

        beforeEach(async () => {
            await backend.openEncrypted(null);
        });

        it('opens after Windows Hello moves from PKCS1-v1_5 to PSS', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            hello.signWithPss();

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'opened'
            });
            expect(await backend.secureEncryptedStore.get('sync/master_key')).toBe('c3d4');
        });

        it('creates its key without checking the TPM a second time', async () => {
            const commandCount = tpm.commands.length;

            await backend.openSecureEncrypted(null, true);

            expect(tpm.commands.slice(commandCount).filter(code => code === 0x153)).toHaveLength(1);
        });

        it('answers mismatch when the launch header is put in place of its own', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            await fs.copyFile(
                path.join(directory, ENCRYPTED_HEADER_FILE),
                path.join(directory, SECURE_ENCRYPTED_HEADER_FILE)
            );

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'mismatch'
            });
        });

        it('reads nothing with a key sealed by someone else under the same credential', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();

            const { installId } = await readHeader();
            const forged = await new HelloSealedKey(
                fakeWindowsSecurityOf(hello, tpm),
                'secureEncrypted',
                logger
            ).create(installId, null);

            if (forged.status !== 'created') {
                throw new Error(`the forged key was ${forged.status}`);
            }

            await fs.writeFile(
                path.join(directory, SECURE_ENCRYPTED_HEADER_FILE),
                JSON.stringify(forged.header)
            );

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'opened'
            });
            await expect(backend.secureEncryptedStore.get('sync/master_key')).rejects.toMatchObject(
                { code: 'CORRUPT' }
            );
        });

        it('stays closed after the launch open', async () => {
            await expect(backend.secureEncryptedStore.get('sync/master_key')).rejects.toMatchObject(
                {
                    code: 'UNAVAILABLE'
                }
            );
        });

        it('answers absent to a read of a scope never written, with no prompt and no header', async () => {
            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'absent'
            });

            expect(secureEncryptedOpenCalls()).toBe(0);
            expect(await fs.readdir(directory)).toEqual([ENCRYPTED_HEADER_FILE]);
        });

        it('creates its header on the first write, signing with the launch credential', async () => {
            const { installId } = await readHeader();

            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'opened'
            });
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');

            expect(hello.signCalls.at(-1)).toEqual({
                credentialName: credentialNameOf(installId),
                mode: 'open'
            });
            expect(hello.credentials.size).toBe(1);
            expect((await fs.readdir(directory)).sort()).toEqual(
                [ENCRYPTED_HEADER_FILE, SECURE_ENCRYPTED_FILE, SECURE_ENCRYPTED_HEADER_FILE].sort()
            );
        });

        it('writes its file with its header, so a write that never comes is not a loss', async () => {
            await backend.openSecureEncrypted(null, true);
            backend.closeSecureEncrypted();

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'opened'
            });
            expect(await backend.secureEncryptedStore.get('sync/master_key')).toBeNull();
        });

        it('uses a key of its own, not the launch one', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');

            const launch = await readHeader();
            const secure = JSON.parse(
                await fs.readFile(path.join(directory, SECURE_ENCRYPTED_HEADER_FILE), 'utf8')
            ) as Header;

            expect(secure.installId).toBe(launch.installId);
            expect(secure.privateArea).not.toBe(launch.privateArea);
            expect(secure.publicArea).not.toBe(launch.publicArea);
        });

        it('raises one prompt while it is open and another after a close', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            await backend.openSecureEncrypted(null, false);

            expect(secureEncryptedOpenCalls()).toBe(1);

            backend.closeSecureEncrypted();

            await expect(backend.secureEncryptedStore.get('sync/master_key')).rejects.toMatchObject(
                {
                    code: 'UNAVAILABLE'
                }
            );
            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'opened'
            });
            expect(secureEncryptedOpenCalls()).toBe(2);
            expect(await backend.secureEncryptedStore.get('sync/master_key')).toBe('c3d4');
        });

        it('leaves the launch scope open when it closes', async () => {
            await backend.encryptedStore.set('sync/sync_key', 'a1b2');
            await backend.openSecureEncrypted(null, true);
            backend.closeSecureEncrypted();

            expect(await backend.encryptedStore.get('sync/sync_key')).toBe('a1b2');
        });

        it('wipes every decrypted chunk the cipher handed back', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();

            const update = vi.spyOn(Decipheriv.prototype, 'update');

            await backend.openSecureEncrypted(null, false);
            await backend.secureEncryptedStore.get('sync/master_key');
            backend.closeSecureEncrypted();

            const chunks = update.mock.results.map(result => result.value as Buffer);

            update.mockRestore();

            expect(chunks.length).toBeGreaterThan(0);
            expect(chunks.every(chunk => chunk.every(byte => byte === 0))).toBe(true);
        });

        it('stays closed when a close arrives while the prompt is up', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();

            const opening = backend.openSecureEncrypted(null, false);

            backend.closeSecureEncrypted();

            await expect(opening).resolves.toEqual({ state: 'failed' });
            await expect(backend.secureEncryptedStore.get('sync/master_key')).rejects.toMatchObject(
                {
                    code: 'UNAVAILABLE'
                }
            );
        });

        it('writes no header when a close arrives during the first prompt', async () => {
            vi.spyOn(hello, 'sign').mockImplementationOnce((...parameters) => {
                backend.closeSecureEncrypted();

                return hello.sign(...parameters);
            });

            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'failed'
            });
            await expect(
                fs.stat(path.join(directory, SECURE_ENCRYPTED_HEADER_FILE))
            ).rejects.toMatchObject({ code: 'ENOENT' });
            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'opened'
            });
        });

        it('removes the header when the scope file cannot be created', async () => {
            vi.spyOn(backend.secureEncryptedStore, 'clear').mockRejectedValueOnce(
                new Error('disk full')
            );

            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'failed'
            });
            await expect(
                fs.stat(path.join(directory, SECURE_ENCRYPTED_HEADER_FILE))
            ).rejects.toMatchObject({ code: 'ENOENT' });
            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'opened'
            });
        });

        it('answers cancelled and writes no header when the first prompt is closed', async () => {
            hello.answerWith('cancelled');

            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'cancelled'
            });
            expect(await fs.readdir(directory)).toEqual([ENCRYPTED_HEADER_FILE]);
        });

        it('answers lost when the credential is gone', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            hello.credentials.clear();

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'lost'
            });
        });

        it('answers lost when its header is missing while its file exists', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            await fs.rm(path.join(directory, SECURE_ENCRYPTED_HEADER_FILE));

            await expect(backend.openSecureEncrypted(null, true)).resolves.toEqual({
                state: 'lost'
            });
            expect(secureEncryptedOpenCalls()).toBe(1);
        });

        it('answers lost when its file is missing while its header exists', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            await fs.rm(path.join(directory, SECURE_ENCRYPTED_FILE));

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'lost'
            });
        });

        it('answers mismatch when the credential signs differently', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            backend.closeSecureEncrypted();
            hello.rotateKey();

            await expect(backend.openSecureEncrypted(null, false)).resolves.toEqual({
                state: 'mismatch'
            });
        });

        it('makes the launch open lost when only its header survives', async () => {
            await backend.openSecureEncrypted(null, true);
            await backend.secureEncryptedStore.set('sync/master_key', 'c3d4');
            await fs.rm(path.join(directory, ENCRYPTED_HEADER_FILE));
            await fs.rm(path.join(directory, SECURE_ENCRYPTED_FILE));

            await expect(reopen().openEncrypted(null)).resolves.toEqual({ state: 'lost' });
        });
    });

    describe('the presence check', () => {
        it('answers false when Windows Hello fails to say whether it is available', async () => {
            vi.spyOn(hello, 'isSupported').mockRejectedValueOnce(new Error('RPC failed'));

            await expect(backend.isPresenceCheckAvailable()).resolves.toBe(false);
            expect(warn).toHaveBeenCalledOnce();
        });

        it('answers false when the Windows Hello prompt fails', async () => {
            vi.spyOn(hello, 'verifyPresence').mockRejectedValueOnce(new Error('invalid window'));

            await expect(backend.verifyPresence(null, 'confirm')).resolves.toBe(false);
            expect(warn).toHaveBeenCalledOnce();
        });
    });

    describe('protectProcess', () => {
        it('narrows this process and a renderer by its id', () => {
            backend.protectProcess(null);
            backend.protectProcess(4242);

            expect(hello.protectedProcesses).toEqual([null, 4242]);
        });

        it('keeps running when the platform refuses', () => {
            hello.failProtection();

            expect(() => backend.protectProcess(null)).not.toThrow();
            expect(warn).toHaveBeenCalledOnce();
        });
    });

    describe('areSecretStoresInitialised', () => {
        it('is false before anything exists and true once the header does', async () => {
            await expect(backend.areSecretStoresInitialised()).resolves.toBe(false);

            await backend.openEncrypted(null);

            await expect(backend.areSecretStoresInitialised()).resolves.toBe(true);
        });

        it('is true when the header is missing over existing data', async () => {
            await backend.openEncrypted(null);
            await backend.encryptedStore.set('sync/sync_key', 'a1b2');
            await fs.rm(path.join(directory, ENCRYPTED_HEADER_FILE));

            await expect(reopen().areSecretStoresInitialised()).resolves.toBe(true);
        });
    });
});
