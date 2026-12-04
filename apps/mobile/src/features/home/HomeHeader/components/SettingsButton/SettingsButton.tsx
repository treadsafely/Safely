import { View } from 'react-native';

import { IndicatorDot, useSettingsIndicators } from '@mobile/features/settings';
import { Icon, Sliders16 } from '@mobile/shared/ui/Icon';

import { styles } from './SettingsButton.styles';

export const SettingsButton = () => {
    const indicators = useSettingsIndicators();
    const tone = indicators.safety ?? indicators.updates;

    return (
        <View>
            <Icon icon={Sliders16} color="secondary" />
            {tone && (
                <View style={styles.dot}>
                    <IndicatorDot tone={tone} />
                </View>
            )}
        </View>
    );
};
