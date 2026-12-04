import type { StaticScreenProps } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';

import { useFlameMint } from '@mobile/entities/flame-mint';
import { MintSetupDetails, useMintSetupPeriodLabel } from '@mobile/features/flame-mint';
import { Screen, Text } from '@mobile/shared/ui';

import { styles } from './MintSetupScreen.styles';

type MintSetupScreenProps = StaticScreenProps<{
    setupId: string;
}>;

export const MintSetupScreen = (props: MintSetupScreenProps) => {
    const { setupId } = props.route.params;
    const { t } = useTranslation();
    const mint = useFlameMint();
    const periodLabel = useMintSetupPeriodLabel();
    const setup = mint.setups.find(item => item.id === setupId);

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.BackButton />
                {setup && (
                    <Screen.Header.Title>
                        <Text variant="titleS" color="primary" textAlign="center">
                            {t('mint.setups.setupTitle', { index: setup.index })}
                        </Text>
                        <Text variant="bodyM" color="secondary" textAlign="center">
                            {periodLabel(setup)}
                        </Text>
                    </Screen.Header.Title>
                )}
            </Screen.Header>
            <Screen.Scrollable contentContainerStyle={styles.content}>
                {setup && <MintSetupDetails setup={setup} />}
            </Screen.Scrollable>
        </Screen>
    );
};
