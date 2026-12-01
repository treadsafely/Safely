import { createContext, useContext } from 'react';

import type { SecureEncryptedStoreAccess } from './SecureEncryptedStoreAccess';

export const SecureEncryptedStoreAccessContext = createContext<SecureEncryptedStoreAccess | null>(
    null
);

export function useSecureEncryptedStoreAccess(): SecureEncryptedStoreAccess {
    const access = useContext(SecureEncryptedStoreAccessContext);

    if (access === null) {
        throw new Error('useSecureEncryptedStoreAccess is used outside SecretStoreGate');
    }

    return access;
}
