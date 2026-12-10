import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { AddMintNodeFormModal } from '@mobile/screens/AddMintNodeFormModal';
import { AddMintNodeReviewModal } from '@mobile/screens/AddMintNodeReviewModal';

export const AddMintNodeStack = createNativeStackNavigator({
    initialRouteName: 'AddMintNodeFormModal',
    screens: {
        AddMintNodeFormModal: AddMintNodeFormModal,
        AddMintNodeReviewModal: AddMintNodeReviewModal
    },
    screenOptions: {
        headerShown: false
    }
});
