import { useNavigation } from '@react-navigation/core';
import { useScrollToTop } from '@react-navigation/native';
import { useRef } from 'react';
import type { ScrollView } from 'react-native';

import { useFlameMint } from '@mobile/entities/flame-mint';
import { MintPriceChart } from '@mobile/features/chart';
import { MintHistory, MintStatusCard, useStopMintConfirmation } from '@mobile/features/flame-mint';
import { HomeHeader } from '@mobile/features/home';
import { Screen } from '@mobile/shared/ui';

import { styles } from './MintFlameScreen.styles';

export const MintFlameScreen = () => {
    const navigation = useNavigation();
    const scrollRef = useRef<ScrollView>(null);
    const mint = useFlameMint();
    const confirmStop = useStopMintConfirmation();

    useScrollToTop(scrollRef);

    const openSetup = () => navigation.navigate('MintSetupModal');

    return (
        <Screen>
            <HomeHeader />
            <Screen.Scrollable ref={scrollRef} contentContainerStyle={styles.content}>
                <MintPriceChart currentPriceSats={mint.currentPriceSats} />
                <MintStatusCard onStart={openSetup} onManage={openSetup} onStop={confirmStop} />
                <MintHistory />
            </Screen.Scrollable>
        </Screen>
    );
};
