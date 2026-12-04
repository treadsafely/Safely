import { useNavigation } from '@react-navigation/native';
import { useCallback, useState } from 'react';

import {
    AccountLinkState,
    useAccountLinkState,
    useCompleteSyncOnboarding,
    useSyncOnboardingCompletedQuery
} from '@safely/ux';

import { ArrowLeft16, Icon, Screen } from '@mobile/shared/ui';

import { ProtectedView } from './components/ProtectedView';
import { SoloView } from './components/SoloView';
import { SyncOnboarding } from './components/SyncOnboarding';
import { shouldShowSyncOnboarding } from './shouldShowSyncOnboarding';

export const SafetyScreen = () => {
    const navigation = useNavigation();
    const linkState = useAccountLinkState();

    const { data: completed } = useSyncOnboardingCompletedQuery();
    const { mutateAsync: complete } = useCompleteSyncOnboarding();
    const [forceOpen, setForceOpen] = useState(false);

    const overlayVisible = shouldShowSyncOnboarding({
        forceOpen,
        completed
    });

    const handleOnboardingFinish = useCallback(() => {
        setForceOpen(false);
        void complete();
    }, [complete]);

    const handleConnect = useCallback(() => {
        navigation.navigate('LinkDeviceWarningModal');
    }, [navigation]);

    const renderContent = () => {
        switch (linkState) {
            case AccountLinkState.PROTECTED:
                return (
                    <ProtectedView
                        onLinkDevice={handleConnect}
                        onAbout={() => setForceOpen(true)}
                    />
                );
            case AccountLinkState.SOLO:
                return <SoloView onLinkDevice={handleConnect} onAbout={() => setForceOpen(true)} />;
            default:
                return null;
        }
    };

    return (
        <Screen>
            <Screen.Header variant="left">
                <Screen.Header.Button onPress={navigation.goBack}>
                    <Icon icon={ArrowLeft16} />
                </Screen.Header.Button>
            </Screen.Header>

            {renderContent()}

            {overlayVisible && <SyncOnboarding onFinish={handleOnboardingFinish} />}
        </Screen>
    );
};
