import { useTranslation } from 'react-i18next';

import { MintSetupHistory } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

import { styles } from './MintSetupsScreen.styles';

export const MintSetupsScreen = () => {
    const { t } = useTranslation();

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.BackButton />
                <Screen.Header.Title>{t('mint.setups.title')}</Screen.Header.Title>
            </Screen.Header>
            <Screen.Scrollable contentContainerStyle={styles.content}>
                <MintSetupHistory />
            </Screen.Scrollable>
        </Screen>
    );
};
