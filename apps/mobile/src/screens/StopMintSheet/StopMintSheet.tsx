import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { mintMockStore } from '@mobile/entities/flame-mint';
import { BottomSheetScreen } from '@mobile/shared/navigation';
import { Button, Text, useBottomSheet } from '@mobile/shared/ui';

import { styles } from './StopMintSheet.styles';

const StopMintContent = () => {
    const { t } = useTranslation();
    const { close } = useBottomSheet();

    const handleStop = () => {
        mintMockStore.stop();
        close();
    };

    return (
        <View style={styles.content}>
            <View style={styles.titleBox}>
                <Text textAlign="center" variant="titleM">
                    {t('mint.stop.title')}
                </Text>
                <Text textAlign="center" variant="bodyL" color="secondary">
                    {t('mint.stop.message')}
                </Text>
            </View>
            <View style={styles.footer}>
                <Button type="destructive" size="large" onPress={handleStop}>
                    {t('mint.stop.confirm')}
                </Button>
                <Button type="secondary" size="large" onPress={close}>
                    {t('mint.stop.cancel')}
                </Button>
            </View>
        </View>
    );
};

export const StopMintSheet = () => {
    return (
        <BottomSheetScreen>
            <StopMintContent />
        </BottomSheetScreen>
    );
};
