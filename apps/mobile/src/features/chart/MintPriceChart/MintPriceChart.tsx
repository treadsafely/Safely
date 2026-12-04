import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSharedValue } from 'react-native-reanimated';
import { useUnistyles } from 'react-native-unistyles';

import { useChartStartDate } from '@safely/ux';

import { buildMockMintPrices, useMintFormat } from '@mobile/entities/flame-mint';
import { Text } from '@mobile/shared/ui';
import type { ChartPoint } from '@mobile/shared/utils/chart';

import { styles } from './MintPriceChart.styles';
import { ChartFooter, ChartLine, ChartPeriods } from '../Chart/components';
import { PriceDiff } from '../Chart/components/ChartHeader/PriceDiff';
import { ChartPeriod } from '../Chart/config';
import { useCrosshair, usePriceDiff } from '../Chart/hooks';

type MintPriceChartProps = {
    currentPriceSats: number;
};

export const MintPriceChart = (props: MintPriceChartProps) => {
    const { currentPriceSats } = props;
    const { t } = useTranslation();
    const { theme } = useUnistyles();
    const format = useMintFormat();
    const [selectedPeriod, setSelectedPeriod] = useState(ChartPeriod.ONE_MONTH);
    const chartPointsShared = useSharedValue<ChartPoint[]>([]);
    const pathFractionsShared = useSharedValue<number[]>([]);

    const startDate = useChartStartDate(selectedPeriod);
    const prices = useMemo(() => buildMockMintPrices(startDate, Date.now()), [startDate]);
    const crosshair = useCrosshair({ chartPointsShared, pathFractionsShared, selectedPeriod });
    const priceDiff = usePriceDiff({ prices, selectedPeriod });

    const displayPrice = crosshair.activePrice ?? currentPriceSats;
    const displayPriceDiff = crosshair.activePriceDiff ?? priceDiff;

    const priceDiffStyle = useAnimatedStyle(
        () => ({
            opacity:
                !crosshair.activePrice || crosshair.activePriceDiff
                    ? withTiming(1, { duration: 120, easing: Easing.inOut(Easing.ease) })
                    : withTiming(0.56, { duration: 180, easing: Easing.inOut(Easing.ease) })
        }),
        [crosshair.activePrice, crosshair.activePriceDiff]
    );

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <View>
                    <Text variant="bodyM" color="secondary">
                        {t('mint.chart.title')}
                    </Text>
                    <Text monospace variant="titleM">
                        {format.price(displayPrice)}
                    </Text>
                </View>
                <Animated.View style={priceDiffStyle}>
                    <PriceDiff priceDiff={displayPriceDiff} />
                </Animated.View>
            </View>
            <ChartPeriods selectedPeriod={selectedPeriod} onSelectPeriod={setSelectedPeriod} />
            <ChartLine
                startDate={startDate}
                prices={prices}
                selectedPeriod={selectedPeriod}
                chartPointsShared={chartPointsShared}
                pathFractionsShared={pathFractionsShared}
                primaryCrosshair={crosshair.primaryCrosshair}
                secondaryCrosshair={crosshair.secondaryCrosshair}
                gesture={crosshair.gesture}
                lineColor={theme.colors.brand.flame}
            />
            <ChartFooter
                startDate={startDate}
                selectedPeriod={selectedPeriod}
                primaryCrosshair={crosshair.primaryCrosshair}
                isTimeLabelReady={crosshair.isTimeLabelReady}
                formattedTime={crosshair.formattedTime}
                secondaryCrosshair={crosshair.secondaryCrosshair}
            />
        </View>
    );
};
