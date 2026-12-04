import { useNavigation } from '@react-navigation/core';
import { useCallback } from 'react';

export function useStopMintConfirmation() {
    const navigation = useNavigation();

    return useCallback(() => {
        navigation.navigate('StopMintSheet');
    }, [navigation]);
}
