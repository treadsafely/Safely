import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { MnemonicResource, PortfolioNetworkType } from '@safely/core';
import { OnboardingAbortedError } from '@safely/sync';
import type {
    IUnlockableSecuredEncryptedStorage,
    LedgerAccountsSelection,
    OnboardedAccount
} from '@safely/ux';
import {
    SecurityCheckCancelledError,
    useAccountConnectedCallback,
    useAppContext,
    useCreateAccount,
    useCreateExistingAccountConnector,
    useErrorToast,
    useHasAccount,
    useLedgerFirstPortfolio,
    useLoader,
    useToast,
    useTranslate
} from '@safely/ux';
import { useLedgerFlow } from '@safely/web-ui';

import { ROUTE, unlock } from '../../shared';
import { isBiometryAvailable } from '../biometry';
import { usePasscode } from '../passcode';
import { useSecureEncryptedStoreAccess } from '../secret-store';

export type OnboardingStep =
    'import' | 'watch' | 'ledger' | 'signIn' | 'signInSuccess' | 'passcode' | 'biometry';

type OnboardingSource =
    | { kind: 'generated' }
    | { kind: 'imported'; mnemonic: string[] }
    | { kind: 'flameDevnet'; mnemonic: string[]; walletName: string }
    | { kind: 'watchOnly'; input: string }
    | { kind: 'ledger'; selection: LedgerAccountsSelection }
    | { kind: 'signedIn' };

const NO_PORTFOLIOS: never[] = [];

export function useOnboardingFlow() {
    const navigate = useNavigate();
    const t = useTranslate();
    const toast = useToast();
    const { set: setPasscode } = usePasscode();
    const { mutateAsync: createAccount } = useCreateAccount({ setActive: true });
    const { withLoader } = useLoader();
    const errorToast = useErrorToast({
        InvalidMnemonicError: 'importWalletScreen.errors.invalidMnemonic'
    });
    const {
        storage: {
            sync: { getSecureEncrypted }
        }
    } = useAppContext();

    const hasAccount = useHasAccount();
    const signIn = useCreateExistingAccountConnector();
    const secureEncryptedStoreAccess = useSecureEncryptedStoreAccess();
    const toLedgerFirstPortfolio = useLedgerFirstPortfolio();
    const signInStorage = useRef<IUnlockableSecuredEncryptedStorage | null>(null);

    const isSignedInWithoutPasscode = hasAccount && unlock === 'appPasscode';
    const [step, setStep] = useState<OnboardingStep | null>(
        isSignedInWithoutPasscode ? 'passcode' : null
    );
    const [inviterIkPubHex, setInviterIkPubHex] = useState<string | null>(null);
    const source = useRef<OnboardingSource | null>(
        isSignedInWithoutPasscode ? { kind: 'signedIn' } : null
    );

    const closeSignInStorage = useCallback(() => {
        signInStorage.current?.[Symbol.dispose]();
        signInStorage.current = null;
    }, []);

    useEffect(() => closeSignInStorage, [closeSignInStorage]);

    const close = useCallback(() => {
        source.current = null;
        signIn.reset();
        closeSignInStorage();
        setStep(null);
    }, [signIn, closeSignInStorage]);
    const openImport = useCallback(() => setStep('import'), []);
    const openWatch = useCallback(() => setStep('watch'), []);

    const createAccountFrom = useCallback(
        async (pending: OnboardingSource) => {
            await withLoader(async () => {
                using secureEncryptedStorage = getSecureEncrypted();
                secureEncryptedStorage.UNSAFE_SKIP_SECURITY_CHECK_unlock();

                if (pending.kind === 'imported') {
                    using mnemonicAccessor = new MnemonicResource(pending.mnemonic);

                    await createAccount({
                        secureEncryptedStorage,
                        firstPortfolio: {
                            kind: 'imported',
                            mnemonicAccessor,
                            networkType: PortfolioNetworkType.MAINNET
                        }
                    });
                    return;
                }

                if (pending.kind === 'flameDevnet') {
                    using mnemonicAccessor = new MnemonicResource(pending.mnemonic);

                    await createAccount({
                        secureEncryptedStorage,
                        firstPortfolio: { kind: 'flameDevnet', mnemonicAccessor },
                        firstPortfolioName: pending.walletName
                    });

                    return;
                }

                if (pending.kind === 'watchOnly') {
                    await createAccount({
                        secureEncryptedStorage,
                        firstPortfolio: {
                            kind: 'watchOnly',
                            input: pending.input,
                            networkType: PortfolioNetworkType.MAINNET
                        }
                    });
                    return;
                }

                if (pending.kind === 'ledger') {
                    await createAccount({
                        secureEncryptedStorage,
                        ...toLedgerFirstPortfolio(pending.selection)
                    });
                    return;
                }

                await createAccount({
                    secureEncryptedStorage,
                    firstPortfolio: { kind: 'generated' }
                });
            });
        },
        [withLoader, getSecureEncrypted, createAccount, toLedgerFirstPortfolio]
    );

    const createAndOpenMain = useCallback(async () => {
        const pending = source.current;

        if (pending === null) {
            return;
        }

        try {
            if (pending.kind !== 'signedIn') {
                await createAccountFrom(pending);
            }
        } catch (error) {
            if (!(error instanceof SecurityCheckCancelledError)) {
                errorToast(error);
            }
            return;
        }

        source.current = null;
        await navigate({ to: ROUTE.main, replace: true });
    }, [createAccountFrom, errorToast, navigate]);

    const completeWith = useCallback(
        (pending: OnboardingSource) => {
            source.current = pending;

            if (unlock === 'deviceCredential') {
                void createAndOpenMain();
                return;
            }

            setStep('passcode');
        },
        [createAndOpenMain]
    );

    const ledger = useLedgerFlow({
        portfolios: NO_PORTFOLIOS,
        onExit: close,
        onDone: close,
        onAccountsSelected: useCallback(
            (selection: LedgerAccountsSelection) => completeWith({ kind: 'ledger', selection }),
            [completeWith]
        )
    });

    const startLedger = ledger.start;
    const openLedger = useCallback(() => {
        startLedger();
        setStep('ledger');
    }, [startLedger]);

    const startCreate = useCallback(() => completeWith({ kind: 'generated' }), [completeWith]);

    const onMnemonicReady = useCallback(
        (mnemonic: string[]) => completeWith({ kind: 'imported', mnemonic }),
        [completeWith]
    );

    const startFlameDevnet = useCallback(
        (mnemonic: string[], walletName: string) =>
            completeWith({ kind: 'flameDevnet', mnemonic, walletName }),
        [completeWith]
    );

    const onWatchInputReady = useCallback(
        (input: string) => completeWith({ kind: 'watchOnly', input }),
        [completeWith]
    );

    const startSignIn = useCallback(async () => {
        if (signInStorage.current !== null) {
            return;
        }

        signIn.reset();

        /* the store stays open until the pairing ends: the connector reads it while the QR is up */
        const secureEncryptedStorage = getSecureEncrypted();
        secureEncryptedStorage.UNSAFE_SKIP_SECURITY_CHECK_unlock();
        signInStorage.current = secureEncryptedStorage;

        try {
            // opened for writing now, on the click: left to the first write, the platform prompt would come up when the other device scans
            await secureEncryptedStoreAccess.open(true);
            await signIn.mutateAsync({ secureEncryptedStorage });
        } catch (error) {
            // closed from outside meanwhile: that already disposed the storage, and the flow is no longer this call's
            if (signInStorage.current !== secureEncryptedStorage) {
                return;
            }

            closeSignInStorage();

            if (
                !(error instanceof OnboardingAbortedError) &&
                !(error instanceof SecurityCheckCancelledError)
            ) {
                errorToast(error);
            }
            return;
        }

        if (signInStorage.current !== secureEncryptedStorage) {
            return;
        }

        setStep('signIn');
    }, [signIn, getSecureEncrypted, closeSignInStorage, errorToast, secureEncryptedStoreAccess]);

    const onAccountConnected = useCallback(
        (onboarded: OnboardedAccount) => {
            closeSignInStorage();
            setInviterIkPubHex(onboarded.inviterIkPubHex);
            source.current = { kind: 'signedIn' };
            setStep('signInSuccess');
        },
        [closeSignInStorage]
    );

    const onAccountConnectFailed = useCallback(() => {
        closeSignInStorage();
        setStep(null);
        toast({ message: t('signIn.timeout'), duration: 5000 });
    }, [closeSignInStorage, toast, t]);

    useAccountConnectedCallback(signIn.data, onAccountConnected, {
        setAsActive: true,
        onError: onAccountConnectFailed
    });

    const onSignInSuccessContinue = useCallback(
        () => completeWith({ kind: 'signedIn' }),
        [completeWith]
    );

    const goBackFromPasscode = useCallback(() => {
        const pending = source.current;

        source.current = null;

        if (pending?.kind === 'imported') {
            setStep('import');
            return;
        }

        if (pending?.kind === 'ledger') {
            setStep('ledger');
            return;
        }

        setStep(pending?.kind === 'watchOnly' ? 'watch' : null);
    }, []);

    const onPasscodeComplete = useCallback(
        async (passcode: string) => {
            if (source.current === null) {
                return;
            }

            try {
                await setPasscode(passcode);
            } catch (error) {
                errorToast(error);
                return;
            }

            if (await isBiometryAvailable()) {
                setStep('biometry');
                return;
            }

            await createAndOpenMain();
        },
        [setPasscode, errorToast, createAndOpenMain]
    );

    const onBiometryFinished = useCallback(() => void createAndOpenMain(), [createAndOpenMain]);

    return {
        step,
        ledger,
        connectionString: signIn.data?.connectionString,
        inviterIkPubHex,
        close,
        startSignIn,
        onSignInSuccessContinue,
        openImport,
        openWatch,
        openLedger,
        startCreate,
        startFlameDevnet,
        onMnemonicReady,
        onWatchInputReady,
        onPasscodeComplete,
        onBiometryFinished,
        goBackFromPasscode: hasAccount ? undefined : goBackFromPasscode
    };
}
