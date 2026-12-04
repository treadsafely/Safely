import { useNavigation } from '@react-navigation/core';
import { useTranslation } from 'react-i18next';

import { useBootConfig, useLinking } from '@safely/ux';

import { IndicatorDot, useSettingsIndicators } from '@mobile/features/settings';
import { Cell, List } from '@mobile/shared/ui';

export const SettingsGroups = () => {
    const { t } = useTranslation();
    const { openURL } = useLinking();
    const navigation = useNavigation();
    const supportEmail = useBootConfig().references.support.email;
    const indicators = useSettingsIndicators();

    return (
        <List>
            <List.Title>{t('settings.groups.info.title')}</List.Title>
            <List.Group variant="divided">
                <Cell onPress={() => openURL(`mailto:${supportEmail}`)}>
                    <Cell.Content>
                        <Cell.Row>
                            <Cell.Title>{t('settings.groups.info.options.support')}</Cell.Title>
                            <Cell.Value variant="bodyL" color="tertiary">
                                {supportEmail}
                            </Cell.Value>
                        </Cell.Row>
                    </Cell.Content>
                </Cell>
                <Cell
                    onPress={() => navigation.navigate('SettingsModal', { screen: 'UpdatesModal' })}
                >
                    <Cell.Content>
                        <Cell.Row>
                            <Cell.Title>{t('settings.groups.info.options.updates')}</Cell.Title>
                        </Cell.Row>
                    </Cell.Content>
                    {indicators.updates && <IndicatorDot tone={indicators.updates} />}
                    <Cell.Chevron />
                </Cell>
                <Cell
                    onPress={() => navigation.navigate('SettingsModal', { screen: 'LegalModal' })}
                >
                    <Cell.Content>
                        <Cell.Row>
                            <Cell.Title>{t('settings.groups.info.options.legal')}</Cell.Title>
                        </Cell.Row>
                    </Cell.Content>
                    <Cell.Chevron />
                </Cell>
            </List.Group>
        </List>
    );
};
