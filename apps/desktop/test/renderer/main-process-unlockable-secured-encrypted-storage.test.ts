import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { IEnumerableStorage } from '@safely/core';
import type { Logger } from '@safely/sync';
import { SecurityCheckCancelledError } from '@safely/ux';

import { MainProcessUnlockableSecuredEncryptedStorage } from '../../src/renderer/features/secret-store/MainProcessUnlockableSecuredEncryptedStorage';
import type { DesktopSecretStoreBridge } from '../../src/shared/bridge';
import type { SecureEncryptedOpenOutcome } from '../../src/shared/ipc';

const logError = vi.fn();
const logger = { error: logError } as unknown as Logger;

const getItem = vi.fn<IEnumerableStorage['getItem']>(() => Promise.resolve('value'));
const setItem = vi.fn<IEnumerableStorage['setItem']>(() => Promise.resolve());
const removeItemsWithPrefix = vi.fn<IEnumerableStorage['removeItemsWithPrefix']>(() =>
    Promise.resolve()
);

const storage: IEnumerableStorage = {
    getItem,
    setItem,
    removeItem: () => Promise.resolve(),
    clear: () => Promise.resolve(),
    getAllKeys: () => Promise.resolve(['key']),
    getKeysWithPrefix: () => Promise.resolve(['key']),
    removeItemsWithPrefix
};

describe('MainProcessUnlockableSecuredEncryptedStorage', () => {
    let state: SecureEncryptedOpenOutcome['state'];
    const openSecureEncrypted = vi.fn<DesktopSecretStoreBridge['openSecureEncrypted']>();
    const closeSecureEncrypted = vi.fn<DesktopSecretStoreBridge['closeSecureEncrypted']>();
    let secured: MainProcessUnlockableSecuredEncryptedStorage;

    beforeEach(() => {
        vi.clearAllMocks();
        state = 'opened';
        openSecureEncrypted.mockImplementation(() => Promise.resolve({ state }));
        closeSecureEncrypted.mockImplementation(() => Promise.resolve());
        secured = new MainProcessUnlockableSecuredEncryptedStorage(
            storage,
            { openSecureEncrypted, closeSecureEncrypted },
            logger
        );
    });

    it('opens, reads and closes while locked', async () => {
        await expect(secured.getItem('key')).resolves.toBe('value');

        expect(openSecureEncrypted).toHaveBeenCalledWith(false);
        expect(closeSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('closes when a locked operation fails', async () => {
        getItem.mockRejectedValueOnce(new Error('unreadable'));

        await expect(secured.getItem('key')).rejects.toThrow('unreadable');

        expect(closeSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('opens for writing on a write', async () => {
        await secured.setItem('key', 'value');

        expect(openSecureEncrypted).toHaveBeenCalledWith(true);
        expect(setItem).toHaveBeenCalledWith('key', 'value');
    });

    it('stays open from unlock() until dispose, across operations', async () => {
        await secured.unlock();
        await secured.setItem('key', 'value');
        await secured.getItem('key');

        expect(secured.isLocked).toBe(false);
        expect(closeSecureEncrypted).not.toHaveBeenCalled();

        secured[Symbol.dispose]();

        expect(secured.isLocked).toBe(true);
        expect(closeSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('is unlocked by UNSAFE_SKIP_SECURITY_CHECK_unlock() without asking main', async () => {
        secured.UNSAFE_SKIP_SECURITY_CHECK_unlock();

        expect(secured.isLocked).toBe(false);
        expect(openSecureEncrypted).not.toHaveBeenCalled();

        await secured.getItem('key');

        expect(openSecureEncrypted).toHaveBeenCalledWith(false);
        expect(closeSecureEncrypted).not.toHaveBeenCalled();
    });

    it('closes on a dispose that arrives while the unlock prompt is up', async () => {
        let answer = (outcome: SecureEncryptedOpenOutcome): void => void outcome;
        openSecureEncrypted.mockImplementationOnce(
            () =>
                new Promise(resolve => {
                    answer = resolve;
                })
        );

        const unlocking = secured.unlock();
        secured[Symbol.dispose]();

        expect(closeSecureEncrypted).toHaveBeenCalledOnce();

        answer({ state: 'cancelled' });
        await expect(unlocking).rejects.toBeInstanceOf(SecurityCheckCancelledError);
    });

    it('answers a scope never written as empty, without reaching the store', async () => {
        state = 'absent';

        await expect(secured.getItem('key')).resolves.toBeNull();
        await expect(secured.getOwnKeys()).resolves.toEqual([]);
        await secured.clear();

        expect(getItem).not.toHaveBeenCalled();
        expect(removeItemsWithPrefix).not.toHaveBeenCalled();
    });

    it('rejects a closed prompt as a cancelled security check', async () => {
        state = 'cancelled';

        await expect(secured.getItem('key')).rejects.toBeInstanceOf(SecurityCheckCancelledError);
        await expect(secured.unlock()).rejects.toBeInstanceOf(SecurityCheckCancelledError);

        expect(secured.isLocked).toBe(true);
        expect(getItem).not.toHaveBeenCalled();
    });

    it('rejects a store that did not open', async () => {
        state = 'lost';

        await expect(secured.getItem('key')).rejects.toThrow('The secure store did not open: lost');
    });

    it('shares the lock with its children', async () => {
        const child = secured.child('sync');

        await child.getItem('key');

        expect(closeSecureEncrypted).toHaveBeenCalledOnce();

        secured.UNSAFE_SKIP_SECURITY_CHECK_unlock();
        await child.getItem('key');

        expect(getItem).toHaveBeenLastCalledWith('sync..key');
        expect(closeSecureEncrypted).toHaveBeenCalledOnce();
    });

    it('logs a close that main rejected', async () => {
        const failure = new Error('gone');
        closeSecureEncrypted.mockRejectedValueOnce(failure);

        await secured.getItem('key');
        await Promise.resolve();

        expect(logError).toHaveBeenCalledWith('the secure store was not closed', failure);
    });
});
