import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';
import { usePreventRemove } from '@react-navigation/native';
import { notificationAsync, NotificationFeedbackType } from 'expo-haptics';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { FLAME_ASSET } from '@safely/core';
import { useToast } from '@safely/ux';

import { AssetLogo } from '@mobile/entities/asset';
import { useFlameMint, type MintPlan } from '@mobile/entities/flame-mint';
import {
    MintConfirmationDetails,
    resolveMintErrorKey,
    useConfirmMint
} from '@mobile/features/flame-mint';
import { Button, Checkmark96, Icon, Screen, SlideButton, Text } from '@mobile/shared/ui';

import { styles } from './MintConfirmationScreen.styles';

type MintConfirmationState = 'idle' | 'confirming' | 'success';

type MintConfirmationParams = {
    plan: MintPlan;
};

export const MintConfirmationScreen = (props: StaticScreenProps<MintConfirmationParams>) => {
    const { plan } = props.route.params;
    const { t } = useTranslation();
    const navigation = useNavigation();
    const mint = useFlameMint();
    const confirmMint = useConfirmMint();
    const toast = useToast();
    // frozen on mount: the submit flips the status to active before the success title renders
    const [mode] = useState(mint.status === 'active' ? 'manage' : 'start');
    const [state, setState] = useState<MintConfirmationState>('idle');

    usePreventRemove(state === 'confirming', () => {});

    const handleConfirm = async () => {
        setState('confirming');
        try {
            await confirmMint(plan);
            void notificationAsync(NotificationFeedbackType.Success);
            setState('success');
        } catch (error) {
            setState('idle');
            toast({ message: t(resolveMintErrorKey(error)) });
        }
    };

    const handleDone = () => {
        navigation.getParent()?.goBack();
    };

    const isSuccess = state === 'success';

    return (
        <Screen>
            <Screen.Header>
                {!isSuccess && <Screen.Header.BackButton />}
                <Screen.Header.Title />
            </Screen.Header>
            <View style={styles.container}>
                <Animated.View
                    key={state === 'success' ? 'success' : 'pending'}
                    entering={isSuccess ? FadeIn.duration(150).delay(150) : undefined}
                    exiting={FadeOut.duration(150)}
                    style={styles.titleBox}
                >
                    {isSuccess ? (
                        <Icon icon={Checkmark96} color="accentGreen" />
                    ) : (
                        <View style={styles.logo}>
                            <AssetLogo asset={FLAME_ASSET} size="xlarge" />
                        </View>
                    )}
                    <Text style={styles.title} variant="titleM" textAlign="center">
                        {t(
                            isSuccess
                                ? `mint.confirm.success.${mode}`
                                : `mint.confirm.title.${mode}`
                        )}
                    </Text>
                </Animated.View>
                <MintConfirmationDetails plan={plan} />
                <View style={styles.footer}>
                    {isSuccess ? (
                        <Animated.View entering={FadeIn.duration(150)}>
                            <Button size="large" type="secondary" onPress={handleDone}>
                                {t('mint.confirm.done')}
                            </Button>
                        </Animated.View>
                    ) : (
                        <Animated.View exiting={FadeOut.duration(150)}>
                            <SlideButton
                                label={t(`mint.confirm.slider.${mode}`)}
                                description={t('mint.confirm.slider.description')}
                                loading={state === 'confirming'}
                                onSlideComplete={() => void handleConfirm()}
                            />
                        </Animated.View>
                    )}
                </View>
            </View>
        </Screen>
    );
};
