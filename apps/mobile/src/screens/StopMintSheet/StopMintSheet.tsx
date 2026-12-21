import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useToast } from '@safely/ux';

import { resolveMintErrorKey, useStopActiveMint } from '@mobile/features/flame-mint';
import { BottomSheetScreen } from '@mobile/shared/navigation';
import { Button, Text, useBottomSheet } from '@mobile/shared/ui';

import { styles } from './StopMintSheet.styles';

const StopMintContent = () => {
    const { t } = useTranslation();
    const { close } = useBottomSheet();
    const toast = useToast();
    const { stop, isPending } = useStopActiveMint();

    const handleStop = async () => {
        try {
            const result = await stop();
            close();
            if (result && !result.isConfirmed) {
                toast({ message: t('mint.stop.unconfirmed') });
            }
        } catch (error) {
            toast({ message: t(resolveMintErrorKey(error)) });
        }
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
                <Button
                    type="destructive"
                    size="large"
                    isLoading={isPending}
                    disabled={isPending}
                    onPress={() => void handleStop()}
                >
                    {t('mint.stop.confirm')}
                </Button>
                <Button type="secondary" size="large" disabled={isPending} onPress={close}>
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
