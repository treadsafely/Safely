import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import { dialog, ipcMain, shell } from 'electron';
import type { ZodType } from 'zod';

import { getCameraAccessStatus, openCameraPrivacySettings, requestCameraAccess } from './camera';
import type { DeepLinkReceiver } from './deep-links';
import { fileTransport, logStore, mainLogger } from './logger';
import type { StoreScope } from './store';
import { clearStores, getSecretBackend, getStore } from './store';
import { whenShown } from './window';
import type { CameraAccessStatus, StoreChannels } from '../shared/ipc';
import {
    IPC_CHANNEL,
    sBiometryAuthenticateRequest,
    sContentProtectionRequest,
    sLogAppendRequest,
    sOpenExternalRequest,
    sSecureEncryptedOpenRequest,
    sStoreKeyRequest,
    sStorePrefixRequest,
    sStoreSetRequest
} from '../shared/ipc';

/** Protocols main is willing to hand to the OS, regardless of what the renderer claims. */
const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'mailto:', 'tg:']);

/**
 * Validated here rather than in the sandboxed preload: main is the authoritative side, and the
 * renderer is not a trusted caller even though it is our own code.
 */
function handle<T>(
    channel: string,
    schema: ZodType<T>,
    handler: (payload: T, event: IpcMainInvokeEvent) => unknown
): void {
    ipcMain.handle(channel, async (event, rawPayload) => {
        assertTrustedSender(event);

        return handler(schema.parse(rawPayload), event);
    });
}

function assertTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent): void {
    if (!isTrustedSender(event)) {
        throw new Error('IPC is only available to the top-level frame');
    }
}

function isTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
    return event.senderFrame !== null && event.senderFrame.parent === null;
}

const windowHandleOf = (window: BrowserWindow | null): Buffer | null =>
    window === null || window.isDestroyed() ? null : window.getNativeWindowHandle();

/* win32 only, where the first unlock prompts: the window is created hidden, and a prompt raised before it shows has nothing to sit over */
async function windowHandleWhenShown(window: BrowserWindow | null): Promise<Buffer | null> {
    if (window !== null && process.platform === 'win32') {
        await whenShown(window);
    }

    return windowHandleOf(window);
}

export function registerIpcHandlers(
    getWindow: () => BrowserWindow | null,
    deepLinks: DeepLinkReceiver
): void {
    ipcMain.handle(IPC_CHANNEL.windowFullScreen, (event): boolean => {
        assertTrustedSender(event);

        return getWindow()?.isFullScreen() ?? false;
    });

    ipcMain.handle(IPC_CHANNEL.deepLink.take, (event): string | null => {
        assertTrustedSender(event);

        return deepLinks.take();
    });

    ipcMain.handle(IPC_CHANNEL.appReload, event => {
        assertTrustedSender(event);
        getWindow()?.reload();
    });

    ipcMain.handle(IPC_CHANNEL.appClearData, async event => {
        assertTrustedSender(event);
        await clearStores();
        await logStore.erase();
        fileTransport.reset();
    });

    ipcMain.on(IPC_CHANNEL.logs.append, (event, rawPayload) => {
        if (!isTrustedSender(event)) {
            return;
        }

        const parsed = sLogAppendRequest.safeParse(rawPayload);

        if (!parsed.success) {
            mainLogger.warn(
                'rejected a log batch from the renderer',
                parsed.error.issues[0]?.message
            );
            return;
        }

        logStore.append(parsed.data.lines);
    });

    ipcMain.handle(IPC_CHANNEL.logs.read, event => {
        assertTrustedSender(event);

        return logStore.read();
    });

    ipcMain.handle(IPC_CHANNEL.logs.erase, event => {
        assertTrustedSender(event);

        return logStore.erase();
    });

    ipcMain.handle(IPC_CHANNEL.logs.share, async event => {
        assertTrustedSender(event);

        const window = getWindow();

        if (process.platform !== 'win32' || window === null) {
            return logStore.share();
        }

        const { canceled, filePath } = await dialog.showSaveDialog(window, {
            defaultPath: `safely-logs-${new Date().toISOString().slice(0, 10)}.ndjson`
        });

        if (!canceled) {
            await logStore.exportTo(filePath);
        }
    });

    handle(IPC_CHANNEL.windowContentProtection, sContentProtectionRequest, payload => {
        getWindow()?.setContentProtection(payload.isEnabled);
    });

    handle(IPC_CHANNEL.openExternal, sOpenExternalRequest, async payload => {
        const { protocol } = new URL(payload.url);

        if (!ALLOWED_EXTERNAL_PROTOCOLS.has(protocol)) {
            throw new Error(`Refusing to open ${protocol} externally`);
        }

        await shell.openExternal(payload.url);
    });

    ipcMain.handle(IPC_CHANNEL.biometry.availability, (event): Promise<boolean> => {
        assertTrustedSender(event);

        return getSecretBackend().isPresenceCheckAvailable();
    });

    handle(IPC_CHANNEL.biometry.authenticate, sBiometryAuthenticateRequest, payload =>
        getSecretBackend().verifyPresence(windowHandleOf(getWindow()), payload.reason)
    );

    ipcMain.handle(IPC_CHANNEL.secretStore.openEncrypted, async event => {
        assertTrustedSender(event);

        return getSecretBackend().openEncrypted(await windowHandleWhenShown(getWindow()));
    });

    ipcMain.handle(
        IPC_CHANNEL.secretStore.areSecretStoresInitialised,
        (event): Promise<boolean> => {
            assertTrustedSender(event);

            return getSecretBackend().areSecretStoresInitialised();
        }
    );

    handle(IPC_CHANNEL.secretStore.openSecureEncrypted, sSecureEncryptedOpenRequest, payload =>
        getSecretBackend().openSecureEncrypted(windowHandleOf(getWindow()), payload.isWrite)
    );

    ipcMain.handle(IPC_CHANNEL.secretStore.closeSecureEncrypted, event => {
        assertTrustedSender(event);
        getSecretBackend().closeSecureEncrypted();
    });

    ipcMain.handle(IPC_CHANNEL.camera.accessStatus, (event): CameraAccessStatus => {
        assertTrustedSender(event);

        return getCameraAccessStatus();
    });

    ipcMain.handle(IPC_CHANNEL.camera.requestAccess, event => {
        assertTrustedSender(event);

        return requestCameraAccess();
    });

    ipcMain.handle(IPC_CHANNEL.camera.openPrivacySettings, event => {
        assertTrustedSender(event);

        return openCameraPrivacySettings();
    });

    registerStoreHandlers(IPC_CHANNEL.store, 'regular');
    registerStoreHandlers(IPC_CHANNEL.encryptedStore, 'encrypted');
    registerStoreHandlers(IPC_CHANNEL.secureEncryptedStore, 'secureEncrypted');
}

/* The stores are resolved per call, not captured: `createStores()` runs after the app is ready. */
function registerStoreHandlers(channels: StoreChannels, scope: StoreScope): void {
    handle(channels.get, sStoreKeyRequest, payload => getStore(scope).get(payload.key));

    handle(channels.set, sStoreSetRequest, payload =>
        getStore(scope).set(payload.key, payload.value)
    );

    handle(channels.remove, sStoreKeyRequest, payload => getStore(scope).remove(payload.key));

    ipcMain.handle(channels.clear, event => {
        assertTrustedSender(event);

        return getStore(scope).clear();
    });

    handle(channels.keys, sStorePrefixRequest, payload => getStore(scope).keys(payload.prefix));

    handle(channels.removePrefix, sStorePrefixRequest, payload =>
        getStore(scope).removeWithPrefix(payload.prefix)
    );
}
