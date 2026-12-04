import { useNavigation } from '@react-navigation/core';
import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useAppContext, useBetaFeedWatched } from '@safely/ux';

import { AboutFeed, type AboutFeedRef } from '@mobile/features/about';
import { ArrowLeft16, Icon, Screen, Text } from '@mobile/shared/ui';
import { useCopy } from '@mobile/shared/utils/copy';

import { styles } from './SafelyBetaScreen.styles';

export const SafelyBetaScreen = () => {
    const { t } = useTranslation();
    const { version } = useAppContext();
    const navigation = useNavigation();
    const { markWatched } = useBetaFeedWatched();
    const handleCopy = useCopy();
    const feedRef = useRef<AboutFeedRef>(null);

    useFocusEffect(
        useCallback(() => {
            void markWatched().then(result => {
                if (result.hadUnread) feedRef.current?.scrollToTop(result.latestTimestamp);
            });
        }, [markWatched])
    );

    return (
        <Screen>
            <Screen.Header variant="center">
                <Screen.Header.Button onPress={navigation.goBack}>
                    <Icon icon={ArrowLeft16} />
                </Screen.Header.Button>
                <Screen.Header.Title>
                    <Text textAlign="center" variant="titleS">
                        {t('safelyBeta.title')}
                    </Text>
                    <Text
                        onPress={() => handleCopy(version, t('safelyBeta.versionCopied'))}
                        textAlign="center"
                        variant="bodyM"
                        color="secondary"
                    >
                        {version}
                    </Text>
                </Screen.Header.Title>
                <View style={styles.headerPlaceholder} />
            </Screen.Header>
            <AboutFeed ref={feedRef} />
        </Screen>
    );
};
