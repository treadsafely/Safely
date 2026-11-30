import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IEnumerableStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import { SecurityCheckCancelledError } from '@safely/ux';

import { SecureEncryptedStoreLease } from '../../src/renderer/features/secret-store/SecureEncryptedStoreLease';
import type { DesktopSecretStoreBridge } from '../../src/shared/bridge';
import type { SecureEncryptedOpenOutcome } from '../../src/shared/ipc';

const logger = { error: vi.fn() } as unknown as Logger;

const getItem = vi.fn<IEnumerableStorage['getItem']>(() => Promise.resolve('value'));
const setItem = vi.fn<IEnumerableStorage['setItem']>(() => Promise.resolve());
const clear = vi.fn<IEnumerableStorage['clear']>(() => Promise.resolve());

const storage: IEnumerableStorage = {
    getItem,
    setItem,
    removeItem: () => Promise.resolve(),
    clear,
    getAllKeys: () => Promise.resolve(['key']),
    getKeysWithPrefix: () => Promise.resolve(['key']),
    removeItemsWithPrefix: () => Promise.resolve()
};

describe('SecureEncryptedStoreLease', () => {
    let state: SecureEncryptedOpenOutcome['state'];
    let openSecureEncrypted: ReturnType<
        typeof vi.fn<DesktopSecretStoreBridge['openSecureEncrypted']>
    >;
    let lockSecureEncrypted: ReturnType<
        typeof vi.fn<DesktopSecretStoreBridge['lockSecureEncrypted']>
    >;
    let lease: SecureEncryptedStoreLease;
    let guarded: IEnumerableStorage;

    beforeEach(() => {
        state = 'opened';
        openSecureEncrypted = vi.fn(() => Promise.resolve({ state }));
        lockSecureEncrypted = vi.fn(() => Promise.resolve());
        lease = new SecureEncryptedStoreLease(
            { openSecureEncrypted, lockSecureEncrypted } as unknown as DesktopSecretStoreBridge,
            logger
        );
        vi.clearAllMocks();
        guarded = lease.guard(storage);
    });

    it('opens for a read, reads and locks when nobody else holds the store', async () => {
        await expect(guarded.getItem('key')).resolves.toBe('value');

        expect(openSecureEncrypted).toHaveBeenCalledWith(false);
        expect(lockSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('keeps the store open across operations while someone holds it', async () => {
        lease.retain();
        await guarded.getItem('key');
        await guarded.setItem('key', 'value');

        expect(lockSecureEncrypted).not.toHaveBeenCalled();

        lease.release();

        expect(lockSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('locks only after the last holder leaves', () => {
        lease.retain();
        lease.retain();
        lease.release();

        expect(lockSecureEncrypted).not.toHaveBeenCalled();

        lease.release();

        expect(lockSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('answers empty for a scope never written, without reaching the store', async () => {
        state = 'absent';

        await expect(guarded.getItem('key')).resolves.toBeNull();
        await expect(guarded.getAllKeys()).resolves.toEqual([]);
        await guarded.clear();

        expect(getItem).not.toHaveBeenCalled();
        expect(clear).not.toHaveBeenCalled();
    });

    it('opens for a write, so a scope never written is created', async () => {
        await guarded.setItem('key', 'value');

        expect(openSecureEncrypted).toHaveBeenCalledWith(true);
        expect(setItem).toHaveBeenCalledWith('key', 'value');
    });

    it('turns a closed prompt into a cancelled security check and still locks', async () => {
        state = 'cancelled';

        await expect(guarded.getItem('key')).rejects.toBeInstanceOf(SecurityCheckCancelledError);

        expect(getItem).not.toHaveBeenCalled();
        expect(lockSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('reports a lost store to its listeners and fails the operation', async () => {
        const onLoss = vi.fn();
        lease.onLoss(onLoss);
        state = 'lost';

        await expect(guarded.getItem('key')).rejects.toThrow();

        expect(onLoss).toHaveBeenCalledWith('lost');
    });

    it('stops asking once the platform says nothing needs opening', async () => {
        state = 'notRequired';

        await guarded.getItem('key');
        await guarded.getItem('key');

        expect(openSecureEncrypted).toHaveBeenCalledOnce();
        expect(lockSecureEncrypted).not.toHaveBeenCalled();
        expect(getItem).toHaveBeenCalledTimes(2);
    });
});
