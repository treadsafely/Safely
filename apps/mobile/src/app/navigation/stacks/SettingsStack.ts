import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { DEEP_LINK_PATHS } from '@safely/ux';

import { AddressBookModal } from '@mobile/screens/AddressBookModal';
import { DevToolsConfigScreen } from '@mobile/screens/DevToolsConfigScreen';
import { DevToolsLogsScreen } from '@mobile/screens/DevToolsLogsScreen';
import { DevToolsScreen } from '@mobile/screens/DevToolsScreen';
import { DevToolsSyncStorageScreen } from '@mobile/screens/DevToolsSyncStorageScreen';
import { DevToolsXpubScreen } from '@mobile/screens/DevToolsXpubScreen';
import { LanguageScreen } from '@mobile/screens/LanguageScreen';
import { LegalScreen } from '@mobile/screens/LegalScreen';
import { MintNodeModal } from '@mobile/screens/MintNodeModal';
import { MintNodesModal } from '@mobile/screens/MintNodesModal';
import { NotificationsScreen } from '@mobile/screens/NotificationsScreen';
import { NotificationsTransactionsScreen } from '@mobile/screens/NotificationsTransactionsScreen';
import { NotificationsWalletsScreen } from '@mobile/screens/NotificationsWalletsScreen';
import { SafelyBetaScreen } from '@mobile/screens/SafelyBetaScreen';
import { SecurityScreen } from '@mobile/screens/SecurityScreen';
import { SettingsScreen } from '@mobile/screens/SettingsScreen';
import { WalletSettingsScreen } from '@mobile/screens/WalletSettingsScreen';

export const SettingsStack = createNativeStackNavigator({
    initialRouteName: 'SettingsRootModal',
    groups: {
        Screens: {
            screens: {
                SettingsRootModal: SettingsScreen,
                WalletSettingsModal: WalletSettingsScreen,
                LanguageModal: LanguageScreen,
                LegalModal: LegalScreen,
                SecurityModal: SecurityScreen,
                UpdatesModal: {
                    screen: SafelyBetaScreen,
                    linking: {
                        path: `${DEEP_LINK_PATHS.tabs.segment}/${DEEP_LINK_PATHS.tabs.updates.segment}`
                    }
                },
                NotificationsModal: NotificationsScreen,
                NotificationsTransactionsModal: NotificationsTransactionsScreen,
                NotificationsWalletsModal: NotificationsWalletsScreen,
                AddressBookModal: AddressBookModal,
                MintNodesModal: MintNodesModal,
                MintNodeModal: MintNodeModal,
                DevToolsModal: DevToolsScreen,
                DevToolsXpubModal: DevToolsXpubScreen,
                DevToolsLogsModal: DevToolsLogsScreen,
                DevToolsSyncStorageModal: DevToolsSyncStorageScreen,
                DevToolsConfigModal: DevToolsConfigScreen
            }
        }
    },
    screenOptions: {
        headerShown: false
    }
});
