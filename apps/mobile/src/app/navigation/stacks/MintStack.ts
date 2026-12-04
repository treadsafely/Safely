import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { MintConfirmationScreen } from '@mobile/screens/MintConfirmationScreen';
import { MintSetupModal } from '@mobile/screens/MintSetupModal';

export const MintStack = createNativeStackNavigator({
    initialRouteName: 'MintSetupFormModal',
    screens: {
        MintSetupFormModal: MintSetupModal,
        MintConfirmationModal: MintConfirmationScreen
    },
    screenOptions: {
        headerShown: false
    }
});
