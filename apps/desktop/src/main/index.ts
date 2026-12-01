import type { BrowserWindow } from 'electron';
import { app, powerMonitor } from 'electron';
import path from 'node:path';

import { APP_URL_SCHEME } from '@safely/ux/deep-link';

import { configureAboutPanel } from './about-panel';
import { readAppInfo } from './app-info';
import { APP_ORIGIN, registerAppProtocol, registerPrivilegedSchemes } from './app-protocol';
import { DeepLinkReceiver } from './deep-links';
import { registerIpcHandlers } from './ipc';
import { logStore, mainLogger } from './logger';
import { installApplicationMenu } from './menu';
import { useSeparateDevUserData } from './paths';
import { hardenSession, hardenWebContents } from './security';
import { createStores, getSecretBackend, getStore } from './store';
import { createMainWindow } from './window';
import { WindowStateStore } from './window-state';
import { IPC_CHANNEL } from '../shared/ipc';
import type { AppState } from '../shared/ipc';

/* `undefined` in a packaged build — the define is only set while the dev server runs */
const devServerUrl: string | undefined = MAIN_WINDOW_VITE_DEV_SERVER_URL;

const allowedOrigins = devServerUrl ? [new URL(devServerUrl).origin, APP_ORIGIN] : [APP_ORIGIN];

let mainWindow: BrowserWindow | null = null;

let pendingMainWindow: Promise<BrowserWindow> | null = null;

/* Set once startup has created the stores the window is built from. */
let canCreateMainWindow = false;

const deepLinks = new DeepLinkReceiver(
    mainLogger,
    () => mainWindow,
    () => revealMainWindow()
);

function notifyAppState(state: AppState): void {
    mainWindow?.webContents.send(IPC_CHANNEL.appState, state);
}

function notifyFullScreen(isFullScreen: boolean): void {
    mainWindow?.webContents.send(IPC_CHANNEL.windowFullScreen, isFullScreen);
}

function ensureMainWindow(): Promise<BrowserWindow> {
    if (mainWindow) {
        return Promise.resolve(mainWindow);
    }

    pendingMainWindow ??= attachMainWindow()
        .then(window => {
            mainWindow = window;
            return window;
        })
        .finally(() => {
            pendingMainWindow = null;
        });

    return pendingMainWindow;
}

function showWindow(window: BrowserWindow): void {
    if (window.isMinimized()) {
        window.restore();
    }

    window.show();
    window.focus();
}

function revealMainWindow(): void {
    if (mainWindow) {
        showWindow(mainWindow);
        return;
    }

    /* Startup creates and shows the window itself, and a failure there is its own to report. */
    if (!canCreateMainWindow) {
        return;
    }

    ensureMainWindow().then(
        window => {
            if (window.isVisible()) {
                showWindow(window);
                return;
            }

            /* Showing before `ready-to-show` flashes an empty window; window.ts shows it then, this focuses after. */
            window.once('ready-to-show', () => window.focus());
        },
        (error: unknown) => {
            mainLogger.error('Main window not created', error);
        }
    );
}

async function attachMainWindow(): Promise<BrowserWindow> {
    const windowState = new WindowStateStore(getStore('regular'), mainLogger);
    const window = createMainWindow(devServerUrl, readAppInfo(), await windowState.read());

    windowState.track(window);

    window.on('focus', () => notifyAppState('active'));
    window.on('blur', () => notifyAppState('inactive'));
    window.on('minimize', () => notifyAppState('background'));
    window.on('restore', () => notifyAppState('active'));
    window.on('show', () => notifyAppState('active'));

    /* macOS hides the window on its way to the full-screen space too, and that is not the app leaving the screen */
    window.on('hide', () => {
        if (app.isHidden() || window.isMinimized()) {
            notifyAppState('background');
        }
    });

    // the renderer closes the secure scope when it is done with it; one that is gone or starting over never will
    window.webContents.on('did-start-navigation', details => {
        if (details.isMainFrame && !details.isSameDocument) {
            getSecretBackend().closeSecureEncrypted();
        }
    });
    window.webContents.on('render-process-gone', () => getSecretBackend().closeSecureEncrypted());

    // per committed navigation: a reload or a crash may bring a new renderer process
    window.webContents.on('did-navigate', () => {
        getSecretBackend().protectProcess(window.webContents.getOSProcessId());
    });

    window.on('enter-full-screen', () => notifyFullScreen(true));
    window.on('leave-full-screen', () => notifyFullScreen(false));

    window.on('closed', () => {
        mainWindow = null;
    });

    return window;
}

const DEBUG_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk'];

if (app.isPackaged && DEBUG_SWITCHES.some(flag => app.commandLine.hasSwitch(flag))) {
    app.exit(1);
}

/* All of these must happen before the app is ready. */
useSeparateDevUserData();
registerPrivilegedSchemes();
app.enableSandbox();
deepLinks.listen();

if (!app.requestSingleInstanceLock()) {
    /* Two renderers would run two sync engines against the same storage. */
    app.quit();
} else {
    app.on('second-instance', (_event, argv) => {
        deepLinks.receiveArguments(argv);
        revealMainWindow();
    });

    app.on('web-contents-created', (_event, contents) => {
        hardenWebContents(contents, allowedOrigins);
    });

    void app
        .whenReady()
        .then(async () => {
            configureAboutPanel();
            installApplicationMenu();

            if (!devServerUrl) {
                registerAppProtocol(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}`));
            }

            /* macOS registers only a scheme the Info.plist declares; the MSIX manifest declares it on Windows */
            if (app.isPackaged && process.platform === 'darwin') {
                app.setAsDefaultProtocolClient(APP_URL_SCHEME);
            }

            hardenSession(devServerUrl);
            /* Before the handlers: an IPC call that arrives without a store must not be served. */
            createStores();
            getSecretBackend().protectProcess(null);
            canCreateMainWindow = true;
            logStore.cleanup();
            registerIpcHandlers(() => mainWindow, deepLinks);

            app.on('did-resign-active', () => notifyAppState('background'));

            powerMonitor.on('lock-screen', () => notifyAppState('background'));
            powerMonitor.on('suspend', () => notifyAppState('background'));

            await ensureMainWindow();
        })
        .catch((error: unknown) => {
            /* A keychain that cannot be reached is fatal, and quitting is the whole point: a window
               without storage would look like a working app writing nowhere. */
            mainLogger.error('Startup failed', error);
            app.exit(1);
        });

    app.on('activate', revealMainWindow);
}
