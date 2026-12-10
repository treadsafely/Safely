import { useNavigation } from '@react-navigation/core';
import { useTranslation } from 'react-i18next';

import { Cell, Icon, PlusAlternate16 } from '@mobile/shared/ui';

type AddMintNodeCellProps = {
    onAdded: (nodeId: string) => void;
};

export const AddMintNodeCell = (props: AddMintNodeCellProps) => {
    const { onAdded } = props;
    const { t } = useTranslation();
    const navigation = useNavigation();

    const handlePress = () => {
        navigation.navigate('AddMintNodeModal', {
            screen: 'AddMintNodeFormModal',
            params: { onAdded }
        });
    };

    return (
        <Cell onPress={handlePress}>
            <Cell.Content>
                <Cell.Title color="link">{t('mint.setup.addNode')}</Cell.Title>
                <Cell.Subtitle>{t('mint.setup.addNodeDescription')}</Cell.Subtitle>
            </Cell.Content>
            <Icon icon={PlusAlternate16} color="accent" />
        </Cell>
    );
};
