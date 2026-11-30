import { createContext, useContext } from 'react';

import type { SecureEncryptedStoreLease } from './SecureEncryptedStoreLease';

export const SecureEncryptedStoreLeaseContext = createContext<SecureEncryptedStoreLease | null>(
    null
);

export function useSecureEncryptedStoreLease(): SecureEncryptedStoreLease {
    const lease = useContext(SecureEncryptedStoreLeaseContext);

    if (lease === null) {
        throw new Error('useSecureEncryptedStoreLease is used outside SecretStoreGate');
    }

    return lease;
}
