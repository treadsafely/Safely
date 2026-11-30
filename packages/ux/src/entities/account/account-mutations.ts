import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef } from 'react';

import type {
    IMnemonicAccessor,
    IMnemonicVault,
    ISilentSecretEncryptor,
    ITreeStorage
} from '@safely/core';
import { MnemonicResource, QrScanCancelledError } from '@safely/core';
import {
    PortfolioBip39,
    PortfolioFlameDevnet,
    PortfolioIdBip39Imported,
    PortfolioIdBip39MasterKeyDerived,
    PortfolioIdLedger,
    PortfolioLedger,
    PortfolioWatchOnlyBtc,
    toPortfolioIdWatchOnly
} from '@safely/core';
import { PortfolioMnemonicFactory } from '@safely/core';
import { assertUnreachable, delay, PortfolioNetworkType } from '@safely/core';
import type {
    ISyncAccount,
    Logger,
    OnboardingConnector as RawOnboardingConnector
} from '@safely/sync';
import { OnboardingAbortedError, SyncStatus, waitForChange } from '@safely/sync';
import type {
    SNextDerivingPortfolioInfo,
    SPortfolio,
    SyncedStorageStructure
} from '@safely/sync-storage';

import type {
    AccountMeta,
    OnboardedAccount,
    OnboardingConnector,
    SyncAccount
} from './account-state';
import { useAccountsQueryConfig } from './account-state';
import { useActiveAccountMeta } from './account-state';
import { useAccounts } from './account-state';
import { useAccountsFactory, useActiveAccount } from './account-state';
import { accountKey } from './keys';
import type { SActivePortfolioSchema } from './local-storage';
import {
    resolveActivePortfolio,
    useAccountLocalStorageFactory,
    useClearActiveAccountLocalStorage
} from './local-storage';
import { accountStore } from './sync-storage/account-store';
import type { IPushSubscriptionSyncer, IUnlockableSecuredEncryptedStorage } from '../../shared';
import {
    AccountDataKey,
    BaseSecureSecretEncryptor,
    useAppContext,
    useLogger,
    usePushSubscriptionSyncer,
    useSharedUxStorage,
    useTranslate
} from '../../shared';
import { useErrorToast } from '../errors';
import { useLoader } from '../loader';
import {
    useCurrentDeviceIkPub,
    useGenerateOwnSyncedDeviceMeta,
    useSetOwnSyncedDeviceMeta
} from '../synced-device';
import { useToast } from '../toast';
import {
    useAccountSyncStorageUpdate,
    useActiveAccountSyncStorageSlotUpdate,
    useActiveAccountSyncStorageUpdate
} from './useAccountSyncStorageUpdate';

export * from './local-storage';
export * from './sync-storage';

export function useNewAccountDefaultName() {
    const accounts = useAccounts();
    const accountsLength = accounts.length ?? 0;
    const t = useTranslate();

    return useMemo(
        () => t('addAccount.defaultName', { number: accountsLength + 1 }),
        [t, accounts]
    );
}

export function useFirstPortfolioName() {
    const t = useTranslate();
    return t('security.groups.wallet.defaultName', { number: 1 });
}

export type AccountPortfolioSource =
    | { kind: 'generated' }
    | {
          kind: 'imported';
          mnemonicAccessor: IMnemonicAccessor & IMnemonicVault;
          networkType: PortfolioNetworkType;
      }
    | { kind: 'flameDevnet'; mnemonicAccessor: IMnemonicAccessor & IMnemonicVault }
    | { kind: 'watchOnly'; input: string; networkType: PortfolioNetworkType }
    | {
          kind: 'ledger';
          masterFingerprint: string;
          deviceModel: string;
          accounts: { index: number; xpub: string; name: string }[];
      };

async function buildFirstPortfolio(params: {
    account: ISyncAccount<SyncedStorageStructure>;
    secureEncryptedStorage: ITreeStorage;
    silentSecretEncryptor: ISilentSecretEncryptor;
    source: AccountPortfolioSource;
    portfolioName: string;
    deviceName: string;
    logger: Logger;
}): Promise<{ portfolio: SPortfolio; nextDerivingInfo: SNextDerivingPortfolioInfo }> {
    const {
        account,
        secureEncryptedStorage,
        silentSecretEncryptor,
        source,
        portfolioName,
        deviceName,
        logger
    } = params;

    const portfolioMnemonicFactory = new PortfolioMnemonicFactory(account, secureEncryptedStorage);

    let portfolio: SPortfolio;

    switch (source.kind) {
        case 'watchOnly': {
            const id = PortfolioWatchOnlyBtc.resolveUserInput(source.input, source.networkType);
            portfolio = PortfolioWatchOnlyBtc.create(id, {
                name: portfolioName,
                icon: toPortfolioIdWatchOnly(id).getFallbackEmoji()
            }).toJSON();
            break;
        }
        case 'imported': {
            const encryptor = new BaseSecureSecretEncryptor(
                account.secureSecretEncryptor,
                secureEncryptedStorage
            );
            const id = await PortfolioIdBip39Imported.create(
                source.mnemonicAccessor,
                source.networkType
            );

            const mnemonic = await source.mnemonicAccessor.getMnemonic();
            using accessor = new MnemonicResource(mnemonic);

            const defaultIcon = PortfolioIdBip39Imported.getFallbackEmoji(accessor);
            using mnemonicAccessor = new MnemonicResource(mnemonic);

            portfolio = await PortfolioBip39.createSerializedPortfolio({
                id,
                mnemonicAccessor: mnemonicAccessor,
                encryptor,
                meta: {
                    name: portfolioName,
                    icon: defaultIcon
                },
                options: { seedRevealedFromDevice: deviceName },
                logger
            });
            break;
        }
        case 'flameDevnet': {
            portfolio = await PortfolioFlameDevnet.createSerializedPortfolio({
                secureSecretEncryptor: new BaseSecureSecretEncryptor(
                    account.secureSecretEncryptor,
                    secureEncryptedStorage
                ),
                silentSecretEncryptor,
                mnemonicAccessor: source.mnemonicAccessor,
                meta: {
                    name: portfolioName,
                    icon: PortfolioIdBip39Imported.getFallbackEmoji(source.mnemonicAccessor)
                },
                logger
            });
            break;
        }
        case 'ledger': {
            const id = new PortfolioIdLedger({
                masterFingerprint: source.masterFingerprint,
                networkType: PortfolioNetworkType.MAINNET
            });
            portfolio = PortfolioLedger.createSerializedPortfolio({
                masterFingerprint: Buffer.from(source.masterFingerprint, 'hex'),
                networkType: PortfolioNetworkType.MAINNET,
                deviceModel: source.deviceModel,
                accounts: source.accounts,
                meta: { name: portfolioName, icon: id.getFallbackEmoji() }
            });
            break;
        }
        case 'generated': {
            const encryptor = new BaseSecureSecretEncryptor(
                account.secureSecretEncryptor,
                secureEncryptedStorage
            );
            using mnemonicAccessor = await portfolioMnemonicFactory.deriveBip39MnemonicResource(0);
            const id = new PortfolioIdBip39MasterKeyDerived({
                derivationIndex: 0,
                networkType: PortfolioNetworkType.MAINNET
            });
            portfolio = await PortfolioBip39.createSerializedPortfolio({
                id,
                mnemonicAccessor,
                encryptor,
                meta: {
                    name: portfolioName,
                    icon: PortfolioIdBip39MasterKeyDerived.getFallbackEmoji(mnemonicAccessor)
                },
                logger
            });
            break;
        }
        default:
            assertUnreachable(source);
    }

    const nextIndex = source.kind === 'generated' ? 1 : 0;
    using nextMnemonicAccessor =
        await portfolioMnemonicFactory.deriveBip39MnemonicResource(nextIndex);
    const nextDerivingInfo: SNextDerivingPortfolioInfo = {
        index: nextIndex,
        emoji: PortfolioIdBip39MasterKeyDerived.getFallbackEmoji(nextMnemonicAccessor).value
    };

    return { portfolio, nextDerivingInfo };
}

async function announceOwnDisconnect(
    accounts: SyncAccount[],
    syncer: IPushSubscriptionSyncer | null
): Promise<void> {
    if (!syncer) return;

    const announcing = accounts
        .filter(
            account => account.syncProvider.syncStatusManager.getStatus() !== SyncStatus.OFFLINE
        )
        .map(account => syncer.announceSyncEvent(account.accountId, 'device-disconnected'));

    await Promise.allSettled(announcing);
}

async function archiveOwnDevices(accounts: SyncAccount[], logger: Logger): Promise<void> {
    const synced = accounts.filter(
        account => account.syncProvider.syncStatusManager.getStatus() !== SyncStatus.OFFLINE
    );

    const archiving = synced.map(async account => {
        const ikPubHex = account.getMyDeviceIkPub().toString('hex');

        await account.syncProvider.transaction(draft => {
            draft
                .at('devicesArchive')
                .entry(ikPubHex)
                .set({ archivedAt: Date.now(), archivedFromIkPubHex: null });
        });

        await account.syncProvider.syncStatusManager.waitForStatus(SyncStatus.SYNCHRONIZED, {
            timeout: ARCHIVE_ON_ERASE_TIMEOUT_MS
        });
    });

    const results = await Promise.allSettled(archiving);
    const failed = results.filter(result => result.status === 'rejected').length;

    if (failed > 0) {
        logger.warn('erase_all_data.archive_failed', { failed, total: synced.length });
    }
}

export function useCreateAccount(options?: { setActive?: boolean }) {
    const client = useQueryClient();
    const factory = useAccountsFactory();
    const { mutateAsync: setActive } = useSetActiveAccount();
    const newAccountName = useNewAccountDefaultName();
    const defaultFirstPortfolioName = useFirstPortfolioName();
    const updateSyncStorage = useAccountSyncStorageUpdate();
    const generateOwnMeta = useGenerateOwnSyncedDeviceMeta();
    const { deviceInfo, storage } = useAppContext();
    const logger = useLogger('account');

    return useMutation<
        ISyncAccount<SyncedStorageStructure>,
        Error,
        {
            name?: string;
            secureEncryptedStorage: ITreeStorage;
            firstPortfolio?: AccountPortfolioSource;
            firstPortfolioName?: string;
        },
        unknown
    >({
        async mutationFn(params) {
            logger.info('creating account', {
                firstPortfolio: params.firstPortfolio?.kind ?? 'none',
                setActive: !!options?.setActive
            });
            await delay();

            const account = await factory.createSyncAccount(params.secureEncryptedStorage);
            const accountDataKey = new AccountDataKey(account, storage.sync);
            await accountDataKey.create(params.secureEncryptedStorage);

            let createdPortfolio: SPortfolio | null = null;
            let nextDerivingInfo: SNextDerivingPortfolioInfo = null;
            if (params.firstPortfolio) {
                const built = await buildFirstPortfolio({
                    account,
                    secureEncryptedStorage: params.secureEncryptedStorage,
                    silentSecretEncryptor: accountDataKey.encryptor(),
                    source: params.firstPortfolio,
                    portfolioName: params.firstPortfolioName ?? defaultFirstPortfolioName,
                    deviceName: deviceInfo.name,
                    logger
                });
                createdPortfolio = built.portfolio;
                nextDerivingInfo = built.nextDerivingInfo;
            }

            await updateSyncStorage(account, draft => {
                draft.set('meta', { name: params?.name ?? newAccountName });

                const { key, value } = generateOwnMeta(account);
                draft.at('devicesMeta').orDefault({}).set(key, value);

                if (createdPortfolio) {
                    draft.set('portfolios', [createdPortfolio]);
                    draft.set('nextDerivingPortfolioInfo', nextDerivingInfo);
                }
            });

            await client.invalidateQueries({ queryKey: accountKey.list.toKey() });

            if (options?.setActive) {
                await setActive(account.accountId);
            }

            logger.info('account created', { accountId: account.accountId });

            return account;
        }
    });
}

function useConnectorMutation<TVars>(
    createConnector: (vars: TVars) => Promise<RawOnboardingConnector<SyncedStorageStructure>>,
    afterOnboarded?: (account: SyncAccount, vars: TVars) => Promise<void>
) {
    const logger = useLogger('account-connect');

    /* a connector nobody is waiting for any more has to be aborted, or it keeps polling */
    const generationRef = useRef(0);

    const mutation = useMutation<OnboardingConnector, Error, TVars>({
        async mutationFn(vars) {
            const generation = ++generationRef.current;

            await delay();
            const connector = await createConnector(vars);

            if (generationRef.current !== generation) {
                logger.info('device onboarding aborted while connecting');
                connector.abort();
                throw new OnboardingAbortedError();
            }

            return {
                connectionString: connector.data.toString('base64url'),
                onboardedPromise: connector.waitForCompletion().then(async onboarded => {
                    await afterOnboarded?.(onboarded.account, vars);

                    return {
                        account: onboarded.account,
                        inviterIkPubHex: onboarded.inviterIkPub?.toString('hex') ?? null
                    };
                }),
                abort() {
                    connector.abort();
                }
            };
        }
    });

    const originalReset = mutation.reset;

    const connectorRef = useRef(mutation.data);

    useEffect(() => {
        connectorRef.current = mutation.data;
    });

    const reset = useCallback(() => {
        generationRef.current++;
        connectorRef.current?.abort();
        originalReset();
    }, [originalReset]);

    return {
        ...mutation,
        reset
    };
}

export function useCreateExistingAccountConnector() {
    const { storage } = useAppContext();
    const factory = useAccountsFactory();
    const logger = useLogger('account-connect');

    return useConnectorMutation(
        ({
            secureEncryptedStorage
        }: {
            secureEncryptedStorage: IUnlockableSecuredEncryptedStorage;
        }) => factory.connectToExistingSyncAccount(secureEncryptedStorage),
        async (account, { secureEncryptedStorage }) => {
            if (secureEncryptedStorage.isLocked) {
                return;
            }

            try {
                await new AccountDataKey(account, storage.sync).create(secureEncryptedStorage);
            } catch (error) {
                logger.warn('the account data key was not derived at sign-in', error);
            }
        }
    );
}

export function useAccountConnectedCallback(
    connector: OnboardingConnector | undefined,
    callback: (onboarded: OnboardedAccount) => void,
    options?: { setAsActive: boolean; onError?: (e: Error) => void }
) {
    const logger = useLogger('account-connect');
    const client = useQueryClient();
    const { mutateAsync: setActive } = useSetActiveAccount();
    const { mutateAsync: updateOwnSyncedDeviceMeta } = useSetOwnSyncedDeviceMeta();
    const setAsActive = options?.setAsActive ?? false;

    useEffect(() => {
        let isReset = false;
        connector?.onboardedPromise
            .then(async onboarded => {
                const { account } = onboarded;
                if (isReset) {
                    return;
                }

                await updateOwnSyncedDeviceMeta(account);

                if (isReset) {
                    return;
                }

                await client.invalidateQueries({ queryKey: accountKey.list.toKey() });
                if (setAsActive) {
                    await setActive(account.accountId);
                }

                logger.info('device onboarding completed', {
                    accountId: account.accountId,
                    setAsActive,
                    hasInviter: onboarded.inviterIkPubHex !== null
                });

                if (onboarded.inviterIkPubHex !== null) {
                    await waitForDeviceMeta(account.accountId, onboarded.inviterIkPubHex, logger);
                }

                if (isReset) {
                    return;
                }

                callback(onboarded);
            })
            .catch(e => {
                if (isReset) {
                    return;
                }

                if (e instanceof OnboardingAbortedError) {
                    logger.info('device onboarding aborted');
                    return;
                }

                logger.error(e);
                options?.onError?.(e instanceof Error ? e : new Error(String(e)));
            });
        return () => {
            connector?.abort();
            isReset = true;
        };
    }, [connector?.onboardedPromise, callback, client, setAsActive]);
}

const DEVICE_META_TIMEOUT_MS = 10_000;

async function waitForDeviceMeta(
    accountId: string,
    ikPubHex: string,
    logger: Logger
): Promise<void> {
    const hasMeta = () =>
        accountStore.getState().accountsData.get(accountId)?.devicesMeta?.[ikPubHex] !== undefined;

    try {
        await waitForChange({
            subscribe: observer => accountStore.subscribe(observer),
            predicate: hasMeta,
            timeoutMs: DEVICE_META_TIMEOUT_MS,
            timeoutError: () => new Error('Device meta did not arrive')
        });
    } catch (e) {
        logger.warn('device meta wait timed out', { ikPubHex, error: e });
    }
}

export function useConnectAccountToNewDevice() {
    const activeAccount = useActiveAccount();
    const errorToast = useErrorToast({
        ReconnectFromAnotherAccountError: 'settings.qrCodeFromAnotherAccount'
    });
    const { withLoader } = useLoader();
    const { qrScanner } = useAppContext();
    const pushSubscriptionSyncer = usePushSubscriptionSyncer();
    const scopedLogger = useLogger('account');

    return useMutation<string, Error, { secureEncryptedStorage: ITreeStorage }, unknown>({
        async mutationFn({ secureEncryptedStorage }) {
            const connectionString = await qrScanner.scan({
                titleTranslationKey: 'qrScan.addDevice.title',
                subTranslationKey: 'qrScan.addDevice.subtitle'
            });
            scopedLogger.info('connecting new device to active account', {
                accountId: activeAccount.accountId
            });
            return await withLoader(async () => {
                const { newDeviceIkPub } = await activeAccount.connectToNewDevice(
                    Buffer.from(connectionString, 'base64url'),
                    secureEncryptedStorage
                );
                const ikPubHex = newDeviceIkPub.toString('hex');
                await waitForDeviceMeta(activeAccount.accountId, ikPubHex, scopedLogger);
                void pushSubscriptionSyncer?.announceSyncEvent(
                    activeAccount.accountId,
                    'device-connected'
                );

                return ikPubHex;
            });
        },
        onSuccess() {
            scopedLogger.info('new device connected');
        },
        onError(error) {
            if (error instanceof QrScanCancelledError) {
                scopedLogger.info('connecting new device cancelled at the QR scan');
                return;
            }

            scopedLogger.error('connecting new device failed', error);
            errorToast(error);
        }
    });
}

export function useSetActiveAccount() {
    const { set } = useSharedUxStorage('activeAccount');
    const client = useQueryClient();
    const accountsQuery = useAccountsQueryConfig();
    const createLocalStorage = useAccountLocalStorageFactory();
    const logger = useLogger('account');

    return useMutation<void, Error, string>({
        async mutationFn(id) {
            logger.info('start set account active', { accountId: id });
            await delay();
            await set(id);

            const accounts = await client.fetchQuery(accountsQuery);
            const account = accounts.find(a => a.accountId === id);
            if (!account) {
                throw new Error('Account not found');
            }

            const localStorage = createLocalStorage(id);
            const stored = await localStorage.get('activePortfolio');
            const next = resolveActivePortfolio(stored, account.syncProvider.get('portfolios'));
            if (next !== stored) {
                await localStorage.set('activePortfolio', next);
            }
            client.setQueryData<SActivePortfolioSchema>(
                accountKey.accountId(id).activePortfolio.toKey(),
                next
            );

            await client.refetchQueries({
                queryKey: accountKey.list.active.toKey()
            });
            logger.info('set account active complete', { accountId: id });
        }
    });
}

export function useChangeAccountMeta() {
    const currentMeta = useActiveAccountMeta();
    const update = useActiveAccountSyncStorageSlotUpdate('meta');

    return useMutation<void, Error, Partial<AccountMeta>>({
        async mutationFn(meta) {
            await update(draft => draft.set({ ...currentMeta, ...meta }));
        }
    });
}

export function useDeleteAccount() {
    const account = useActiveAccount();
    const accountFactory = useAccountsFactory();
    const client = useQueryClient();
    const ikPub = useCurrentDeviceIkPub();
    const { set: setActiveAccountId } = useSharedUxStorage('activeAccount');
    const clearActiveAccountLocalStorage = useClearActiveAccountLocalStorage();
    const update = useActiveAccountSyncStorageUpdate();
    const logger = useLogger('account');

    return useMutation<void, Error, ITreeStorage>({
        async mutationFn(secureEncryptedStorage) {
            logger.info('deleting account', { accountId: account.accountId });
            await update(draft => {
                draft
                    .at('devicesArchive')
                    .entry(ikPub)
                    .set({ archivedAt: Date.now(), archivedFromIkPubHex: null });
            });

            await accountFactory.deleteLocalAccount(account.accountId, secureEncryptedStorage);
            await clearActiveAccountLocalStorage();

            const accounts = client.getQueryData<SyncAccount[]>(accountKey.list.toKey());
            const remaining = accounts?.filter(a => a.accountId !== account.accountId) ?? [];

            logger.info('account deleted', { remainingAccounts: remaining.length });

            if (remaining.length > 0) {
                await setActiveAccountId(remaining[0].accountId);
                client.setQueryData(accountKey.list.toKey(), remaining);
                client.setQueryData(accountKey.list.active.toKey(), remaining[0]);
                client.removeQueries({ queryKey: accountKey.accountId(account.accountId).toKey() });
            }
        }
    });
}

const ARCHIVE_ON_ERASE_TIMEOUT_MS = 3000;

export function useEraseAllData() {
    const {
        clearAllData,
        reloadApp,
        i18n: { t }
    } = useAppContext();
    const toast = useToast();
    const accounts = useAccounts();
    const pushSubscriptionSyncer = usePushSubscriptionSyncer();
    const scopedLogger = useLogger('account');

    return useMutation({
        async mutationFn() {
            scopedLogger.info('erasing all data');

            await announceOwnDisconnect(accounts, pushSubscriptionSyncer);
            await pushSubscriptionSyncer?.reset();
            await archiveOwnDevices(accounts, scopedLogger);

            try {
                await clearAllData();
                reloadApp();
            } catch (e) {
                toast({ type: 'error', message: t('logOutAllAccounts.error') });
                throw e;
            }
        }
    });
}
