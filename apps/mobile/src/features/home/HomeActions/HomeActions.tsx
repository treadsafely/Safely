import { useNavigation } from '@react-navigation/core';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { mintNodeLinkParams } from '@safely/core';
import { useIsActivePortfolioWatchOnly, useScanQrScheme } from '@safely/ux';

import { TEST_ID } from '@mobile/shared/constants';
import { Actions } from '@mobile/shared/ui';
import { ArrowDown28, ArrowTop28, QrCodeScan28 } from '@mobile/shared/ui/Icon';

import { styles } from './HomeActions.styles';

const WATCH_ONLY_OPACITY = 0.56;

export const HomeActions = () => {
    const { t } = useTranslation();
    const navigation = useNavigation();
    const isWatchOnly = useIsActivePortfolioWatchOnly();

    const handleQRScan = useScanQrScheme({
        onResult: useCallback(
            scheme => {
                switch (scheme.name) {
                    case 'btc-transfer':
                    case 'flame-transfer':
                        navigation.navigate('SendAssetModal', {
                            screen: 'SendFormModal',
                            params: {
                                address: scheme.parsed.address,
                                amount: scheme.parsed.amount
                            }
                        });
                        break;
                    case 'mint-node':
                        navigation.navigate('AddMintNodeModal', mintNodeLinkParams(scheme.parsed));
                        break;
                }
            },
            [navigation]
        )
    });

    const handleNavigateToReceiveAsset = useCallback(() => {
        navigation.navigate('ReceiveAssetModal');
    }, [navigation]);

    const handleNavigateToSendAsset = useCallback(() => {
        navigation.navigate('SendAssetModal');
    }, [navigation]);

    const handleWatchOnlyAction = useCallback(() => {
        navigation.navigate('WatchOnlySheet');
    }, [navigation]);

    return (
        <Actions style={styles.container}>
            <Actions.Button
                testID={TEST_ID.home.sendButton}
                title={t('home.actions.send')}
                icon={ArrowTop28}
                onPress={isWatchOnly ? handleWatchOnlyAction : handleNavigateToSendAsset}
                opacity={isWatchOnly ? WATCH_ONLY_OPACITY : 1}
            />
            <Actions.Button
                testID={TEST_ID.home.receiveButton}
                title={t('home.actions.receive')}
                icon={ArrowDown28}
                onPress={handleNavigateToReceiveAsset}
            />
            <Actions.Button
                title={t('home.actions.scan')}
                icon={QrCodeScan28}
                onPress={isWatchOnly ? handleWatchOnlyAction : handleQRScan}
                opacity={isWatchOnly ? WATCH_ONLY_OPACITY : 1}
            />
        </Actions>
    );
};
