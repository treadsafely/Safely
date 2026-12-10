import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';

import type { MintNodeInput } from '@safely/core';

import { AddMintNodeReview } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

type AddMintNodeReviewModalParams = {
    input: MintNodeInput;
    onAdded: (nodeId: string) => void;
};

export const AddMintNodeReviewModal = (props: StaticScreenProps<AddMintNodeReviewModalParams>) => {
    const { input, onAdded } = props.route.params;
    const navigation = useNavigation();

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.BackButton />
                <Screen.Header.Title />
                <Screen.Header.CloseButton />
            </Screen.Header>
            <AddMintNodeReview
                input={input}
                onAdded={node => {
                    navigation.getParent()?.goBack();
                    onAdded(node.id);
                }}
            />
        </Screen>
    );
};
