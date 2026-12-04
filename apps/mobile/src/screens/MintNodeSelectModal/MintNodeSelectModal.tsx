import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';

import { MintNodeList } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

import { styles } from './MintNodeSelectModal.styles';

type MintNodeSelectModalParams = {
    selectedNodeId: string;
    onSelect: (nodeId: string) => void;
};

export const MintNodeSelectModal = (props: StaticScreenProps<MintNodeSelectModalParams>) => {
    const { selectedNodeId, onSelect } = props.route.params;
    const { t } = useTranslation();
    const navigation = useNavigation();

    const handleSelect = (nodeId: string) => {
        onSelect(nodeId);
        navigation.goBack();
    };

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.Title>{t('mint.setup.nodeSheetTitle')}</Screen.Header.Title>
                <Screen.Header.CloseButton />
            </Screen.Header>
            <Screen.Scrollable contentContainerStyle={styles.content}>
                <MintNodeList selectedNodeId={selectedNodeId} onSelect={handleSelect} />
            </Screen.Scrollable>
        </Screen>
    );
};
