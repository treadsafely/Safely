import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { LinkingProtocol, useLinking } from '@safely/ux';

import { MINT_LEARN_MORE_URL } from '@mobile/entities/flame-mint';
import { Button, Text } from '@mobile/shared/ui';

import { styles } from './MintNoNodes.styles';

export const MintNoNodes = () => {
    const { t } = useTranslation();
    const { openURL } = useLinking();

    const handleOpenDocs = () => {
        void openURL(MINT_LEARN_MORE_URL, {
            allowedProtocols: [LinkingProtocol.HTTPS],
            preferInApp: true
        });
    };

    return (
        <View style={styles.container}>
            <View style={styles.textBox}>
                <Text textAlign="center" variant="titleM">
                    {t('mint.noNodes.title')}
                </Text>
                <Text textAlign="center" variant="bodyL" color="secondary">
                    {t('mint.noNodes.description')}
                </Text>
            </View>
            <Button type="primary" size="large" onPress={handleOpenDocs}>
                {t('mint.noNodes.docs')}
            </Button>
        </View>
    );
};
