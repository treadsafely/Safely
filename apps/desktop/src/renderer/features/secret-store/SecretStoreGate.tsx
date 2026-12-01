import type { FC, PropsWithChildren } from 'react';
import { useEffect, useState } from 'react';

import { useAppContext, useToast, useTranslate } from '@safely/ux';
import { LoaderScreen, SecretStoreConsentPage, SecretStoreGatePage } from '@safely/web-ui';

import { SecretStoreSession } from './SecretStoreSession';
import { SecretStoreSessionContext } from './SecretStoreSession.context';
import type { SecureEncryptedStoreAccess } from './SecureEncryptedStoreAccess';
import { SecureEncryptedStoreAccessContext } from './SecureEncryptedStoreAccess.context';
import type { EncryptedOpenFailure } from '../../../shared/ipc';
import { logger } from '../../logger';
import { platform } from '../../platform';

type GateState =
    | { kind: 'pending' }
    | { kind: 'consent' }
    | { kind: 'unlocked' }
    | { kind: 'failed'; failure: EncryptedOpenFailure };

export interface SecretStoreGateProps {
    access: SecureEncryptedStoreAccess;
}

const ERASABLE_FAILURES: ReadonlySet<EncryptedOpenFailure> = new Set(['lost', 'mismatch']);

export const SecretStoreGate: FC<PropsWithChildren<SecretStoreGateProps>> = ({
    access,
    children
}) => {
    const t = useTranslate();
    const { clearAllData, reloadApp } = useAppContext();
    const toast = useToast();
    const [session] = useState(() => new SecretStoreSession());
    const [state, setState] = useState<GateState>({ kind: 'pending' });
    const [attempt, setAttempt] = useState(0);
    const [hasConsented, setHasConsented] = useState(false);

    const retry = (): void => {
        setState({ kind: 'pending' });
        setAttempt(current => current + 1);
    };

    const erase = async (): Promise<void> => {
        try {
            await clearAllData();
        } catch (error) {
            logger.error('the secret store was not erased', error);
            toast({ message: t('logOutAllAccounts.error'), type: 'error' });

            return;
        }

        reloadApp();
    };

    useEffect(() => {
        let isCancelled = false;

        const unlock = async (): Promise<GateState> => {
            if (!hasConsented && !(await platform.secretStore.areSecretStoresInitialised())) {
                return { kind: 'consent' };
            }

            const outcome = await platform.secretStore.openEncrypted();

            if (outcome.state !== 'opened') {
                return { kind: 'failed', failure: outcome.state };
            }

            session.recordUnlock(outcome.isPresenceVerified);

            return { kind: 'unlocked' };
        };

        unlock().then(
            next => {
                if (!isCancelled) {
                    setState(next);
                }
            },
            (error: unknown) => {
                logger.error('the secret store did not answer the unlock', error);

                if (!isCancelled) {
                    setState({ kind: 'failed', failure: 'failed' });
                }
            }
        );

        return () => {
            isCancelled = true;
        };
    }, [attempt, hasConsented, session]);

    useEffect(() => access.onLoss(failure => setState({ kind: 'failed', failure })), [access]);

    if (state.kind === 'unlocked') {
        return (
            <SecureEncryptedStoreAccessContext value={access}>
                <SecretStoreSessionContext value={session}>{children}</SecretStoreSessionContext>
            </SecureEncryptedStoreAccessContext>
        );
    }

    if (state.kind === 'pending') {
        return <LoaderScreen />;
    }

    if (state.kind === 'consent') {
        return (
            <SecretStoreConsentPage
                onContinue={() => {
                    setState({ kind: 'pending' });
                    setHasConsented(true);
                }}
            />
        );
    }

    return (
        <SecretStoreGatePage
            state={state.failure}
            onRetry={retry}
            onErase={ERASABLE_FAILURES.has(state.failure) ? erase : undefined}
        />
    );
};
