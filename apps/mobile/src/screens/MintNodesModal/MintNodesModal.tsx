import { useNavigation } from '@react-navigation/core';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useMintNodes } from '@safely/ux';

import { MintNodeCard } from '@mobile/entities/flame-mint';
import { ChevronRight16, Icon, List, Screen, Text } from '@mobile/shared/ui';

import { styles } from './MintNodesModal.styles';

export const MintNodesModal = () => {
    const { t } = useTranslation();
    const navigation = useNavigation();
    const nodes = useMintNodes();

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.BackButton />
                <Screen.Header.Title>{t('mint.nodes.title')}</Screen.Header.Title>
            </Screen.Header>
            <Screen.Scrollable contentContainerStyle={styles.content}>
                {nodes.length > 0 ? (
                    <List.Group withoutBottomMargin variant="divided">
                        {nodes.map(node => (
                            <MintNodeCard
                                key={node.btcAddress}
                                node={node}
                                onPress={() =>
                                    navigation.navigate('SettingsModal', {
                                        screen: 'MintNodeModal',
                                        params: { nodeBtcAddress: node.btcAddress }
                                    })
                                }
                                trailing={<Icon icon={ChevronRight16} color="tertiary" />}
                            />
                        ))}
                    </List.Group>
                ) : (
                    <View style={styles.empty}>
                        <Text variant="bodyL" color="secondary" textAlign="center">
                            {t('mint.nodes.empty')}
                        </Text>
                    </View>
                )}
                <Text variant="bodyM" color="tertiary" style={styles.hint}>
                    {t('mint.nodes.hint')}
                </Text>
            </Screen.Scrollable>
        </Screen>
    );
};
