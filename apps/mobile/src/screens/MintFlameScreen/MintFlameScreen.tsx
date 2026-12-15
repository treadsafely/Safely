import { useNavigation } from '@react-navigation/core';
import { useScrollToTop } from '@react-navigation/native';
import { useRef } from 'react';
import type { ScrollView } from 'react-native';

import { useAvailableMintNodes } from '@safely/ux';

import { useFlameMint } from '@mobile/entities/flame-mint';
import { MintPriceChart } from '@mobile/features/chart';
import {
    MintHistory,
    MintNoNodes,
    MintStatusCard,
    useStopMintConfirmation
} from '@mobile/features/flame-mint';
import { HomeHeader } from '@mobile/features/home';
import { Screen } from '@mobile/shared/ui';

import { styles } from './MintFlameScreen.styles';

export const MintFlameScreen = () => {
    const navigation = useNavigation();
    const scrollRef = useRef<ScrollView>(null);
    const mint = useFlameMint();
    const confirmStop = useStopMintConfirmation();
    const nodes = useAvailableMintNodes();

    useScrollToTop(scrollRef);

    const openSetup = () => navigation.navigate('MintSetupModal');

    const needsNode =
        !mint.isLoading &&
        nodes.length === 0 &&
        mint.status !== 'active' &&
        mint.stats.mintedFlame === 0;

    if (needsNode) {
        return (
            <Screen>
                <HomeHeader />
                <MintNoNodes />
            </Screen>
        );
    }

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
