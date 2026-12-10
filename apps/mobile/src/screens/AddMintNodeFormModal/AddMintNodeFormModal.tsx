import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';

import { AddMintNodeForm } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

type AddMintNodeFormModalParams = {
    onAdded: (nodeId: string) => void;
};

export const AddMintNodeFormModal = (props: StaticScreenProps<AddMintNodeFormModalParams>) => {
    const { onAdded } = props.route.params;
    const { t } = useTranslation();
    const navigation = useNavigation();

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.Title>{t('mint.addNode.title')}</Screen.Header.Title>
                <Screen.Header.CloseButton />
            </Screen.Header>
            <AddMintNodeForm
                onNext={input =>
                    navigation.navigate('AddMintNodeModal', {
                        screen: 'AddMintNodeReviewModal',
                        params: { input, onAdded }
                    })
                }
            />
        </Screen>
    );
};
