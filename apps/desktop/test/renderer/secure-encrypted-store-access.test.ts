import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IEnumerableStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import { SecurityCheckCancelledError } from '@safely/ux';

import { SecureEncryptedStoreAccess } from '../../src/renderer/features/secret-store/SecureEncryptedStoreAccess';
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

describe('SecureEncryptedStoreAccess', () => {
    let state: SecureEncryptedOpenOutcome['state'];
    let openSecureEncrypted: ReturnType<
        typeof vi.fn<DesktopSecretStoreBridge['openSecureEncrypted']>
    >;
    let closeSecureEncrypted: ReturnType<
        typeof vi.fn<DesktopSecretStoreBridge['closeSecureEncrypted']>
    >;
    let access: SecureEncryptedStoreAccess;
    let guarded: IEnumerableStorage;

    beforeEach(() => {
        state = 'opened';
        openSecureEncrypted = vi.fn(() => Promise.resolve({ state }));
        closeSecureEncrypted = vi.fn(() => Promise.resolve());
        access = new SecureEncryptedStoreAccess(
            { openSecureEncrypted, closeSecureEncrypted } as unknown as DesktopSecretStoreBridge,
            logger
        );
        vi.clearAllMocks();
        guarded = access.guard(storage);
    });

    it('opens for a read and leaves the closing to its caller', async () => {
        await expect(guarded.getItem('key')).resolves.toBe('value');

        expect(openSecureEncrypted).toHaveBeenCalledWith(false);
        expect(closeSecureEncrypted).not.toHaveBeenCalled();
    });

    it('closes the store in main', () => {
        access.close();

        expect(closeSecureEncrypted).toHaveBeenCalledOnce();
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

    it('turns a closed prompt into a cancelled security check', async () => {
        state = 'cancelled';

        await expect(guarded.getItem('key')).rejects.toBeInstanceOf(SecurityCheckCancelledError);

        expect(getItem).not.toHaveBeenCalled();
    });

    it('reports a lost store to its listeners and fails the operation', async () => {
        const onLoss = vi.fn();
        access.onLoss(onLoss);
        state = 'lost';

        await expect(guarded.getItem('key')).rejects.toThrow();

        expect(onLoss).toHaveBeenCalledWith('lost');
    });

    it('stops asking once the platform says nothing needs opening', async () => {
        state = 'notRequired';

        await guarded.getItem('key');
        await guarded.getItem('key');
        access.close();

        expect(openSecureEncrypted).toHaveBeenCalledOnce();
        expect(closeSecureEncrypted).not.toHaveBeenCalled();
        expect(getItem).toHaveBeenCalledTimes(2);
    });
});
