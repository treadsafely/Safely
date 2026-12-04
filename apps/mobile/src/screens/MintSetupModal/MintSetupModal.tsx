import { useNavigation } from '@react-navigation/core';

import { MintSetupForm } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

export const MintSetupModal = () => {
    const navigation = useNavigation();

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.Title />
                <Screen.Header.CloseButton />
            </Screen.Header>
            <MintSetupForm
                onContinue={plan =>
                    navigation.navigate('MintSetupModal', {
                        screen: 'MintConfirmationModal',
                        params: { plan }
                    })
                }
            />
        </Screen>
    );
};
