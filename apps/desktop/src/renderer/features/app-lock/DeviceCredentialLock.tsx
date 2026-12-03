import type { FC, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAppState, useEnteredBackground } from '@safely/ux';
import { SecretStoreGatePage } from '@safely/web-ui';

import { useBiometryPrompt } from '../biometry';
import { useSecretStoreSession } from '../secret-store';

export type DeviceCredentialLockProps = {
    children: ReactNode;
};

export const DeviceCredentialLock: FC<DeviceCredentialLockProps> = ({ children }) => {
    const secretStore = useSecretStoreSession();
    const biometryPrompt = useBiometryPrompt();

    const [isLocked, setIsLocked] = useState(() => !secretStore.hasColdStartPresence());

    useEffect(() => secretStore.clearColdStartPresence(), [secretStore]);

    useEnteredBackground(() => {
        if (!biometryPrompt.isPromptOpen()) {
            setIsLocked(true);
        }
    });

    const unlock = useCallback(() => setIsLocked(false), []);

    return isLocked ? <DeviceCredentialLockScreen onUnlocked={unlock} /> : children;
};

type DeviceCredentialLockScreenProps = {
    onUnlocked: () => void;
};

const DeviceCredentialLockScreen: FC<DeviceCredentialLockScreenProps> = ({ onUnlocked }) => {
    const { current } = useAppState();
    const biometryPrompt = useBiometryPrompt();

    const [isRefused, setIsRefused] = useState(false);
    const hasPromptedRef = useRef(false);

    const prompt = useCallback(() => {
        setIsRefused(false);

        void biometryPrompt.authenticate().then(isPresent => {
            if (isPresent) {
                onUnlocked();
                return;
            }

            setIsRefused(true);
        });
    }, [biometryPrompt, onUnlocked]);

    useEffect(() => {
        if (current === 'background') {
            hasPromptedRef.current = false;
            return;
        }

        if (current === 'active' && !hasPromptedRef.current) {
            hasPromptedRef.current = true;
            prompt();
        }
    }, [current, prompt]);

    return isRefused ? <SecretStoreGatePage state="cancelled" onRetry={prompt} /> : null;
};
