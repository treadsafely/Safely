import { app } from 'electron';
import path from 'node:path';

import { CachedJsonStore } from './cached-json-store';
import { createSecretBackend } from './secret-backend';
import type { SecretBackend, Store, StoreScope } from './types';

type Stores = { regular: Store; backend: SecretBackend };

let stores: Stores | null = null;

/** Created after the app is ready: the path depends on `userData`. */
export function createStores(): void {
    const directory = path.join(app.getPath('userData'), 'store');

    stores = {
        regular: new CachedJsonStore(path.join(directory, 'regular.json')),
        backend: createSecretBackend(directory)
    };
}

function requireStores(): Stores {
    if (!stores) {
        throw new Error('Stores are not initialised yet');
    }

    return stores;
}

export function getStore(scope: StoreScope): Store {
    const current = requireStores();

    switch (scope) {
        case 'regular':
            return current.regular;
        case 'encrypted':
            return current.backend.encryptedStore;
        case 'secureEncrypted':
            return current.backend.secureEncryptedStore;
    }
}

export function getSecretBackend(): SecretBackend {
    return requireStores().backend;
}

/* No flush counterpart on purpose: every write is already on disk before it resolves. */
export async function clearStores(): Promise<void> {
    if (!stores) {
        return;
    }

    await Promise.all([stores.regular.clear(), stores.backend.eraseSecretStores()]);
}

export { SecretStoreError } from './secret-store-error';
export type { SecretBackend, Store, StoreScope } from './types';
