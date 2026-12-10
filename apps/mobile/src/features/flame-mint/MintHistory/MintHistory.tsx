import { useNavigation } from '@react-navigation/core';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useFlameMint, useMintHistory } from '@mobile/entities/flame-mint';
import { ChevronRight16, Icon, List, Text, TouchableOpacity } from '@mobile/shared/ui';

import { MintBurnList } from '../MintBurnList';
import { styles } from './MintHistory.styles';

export const MintHistory = () => {
    const { t } = useTranslation();
    const navigation = useNavigation();
    const mint = useFlameMint();
    const history = useMintHistory(null);

    return (
        <View style={styles.container}>
            {mint.setups.length > 0 && (
                <TouchableOpacity
                    style={styles.setupsLink}
                    hitSlop={12}
                    onPress={() => navigation.navigate('MintSetupsScreen')}
                >
                    <Text variant="bodyM" color="secondary">
                        {t('mint.setups.title')}
                    </Text>
                    <Icon icon={ChevronRight16} color="secondary" />
                </TouchableOpacity>
            )}
            <List.Title>{t('mint.history.title')}</List.Title>
            {history.entries.length === 0 && !history.isLoading ? (
                <View style={styles.empty}>
                    <Text variant="bodyM" color="tertiary" textAlign="center">
                        {t('mint.history.empty')}
                    </Text>
                </View>
            ) : (
                <MintBurnList
                    entries={history.entries}
                    hasMore={history.hasNextPage}
                    isLoadingMore={history.isFetchingNextPage}
                    onLoadMore={history.fetchNextPage}
                />
            )}
        </View>
    );
};
