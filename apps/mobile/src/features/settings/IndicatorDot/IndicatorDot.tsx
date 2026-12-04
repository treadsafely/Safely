import { View } from 'react-native';

import type { IndicatorTone } from '../useSettingsIndicators';
import { styles } from './IndicatorDot.styles';

type IndicatorDotProps = {
    tone: IndicatorTone;
};

export const IndicatorDot = (props: IndicatorDotProps) => {
    styles.useVariants({ tone: props.tone });

    return <View style={styles.dot} />;
};
