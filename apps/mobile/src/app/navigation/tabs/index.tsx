import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import i18next from 'i18next';
import { useEffect, useState } from 'react';

import { DEEP_LINK_PATHS, useHasPortfolio, useIsMintAvailable } from '@safely/ux';

import { MintFlameScreen } from '@mobile/screens/MintFlameScreen';
import { SafetyScreen } from '@mobile/screens/SafetyScreen';
import { Flame32, Home28, Icon, ShieldExclamationmark28 } from '@mobile/shared/ui/Icon';

import { HomeStack } from '../stacks/HomeStack';

const TabBar = (props: BottomTabBarProps) => {
    const hasPortfolio = useHasPortfolio();
    // Defer BottomTabBar render to avoid setState in onLayout before mount
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!hasPortfolio || !mounted) {
        return null;
    }

    return <BottomTabBar {...props} />;
};

export const TabsNavigator = createBottomTabNavigator({
    screens: {
        HomeStack: {
            screen: HomeStack,
            options: () => ({
                title: i18next.t('tabs.home'),
                tabBarIcon: ({ color }) => <Icon icon={Home28} style={{ tintColor: color }} />
            })
        },
        MintFlameScreen: {
            screen: MintFlameScreen,
            if: useIsMintAvailable,
            linking: { path: DEEP_LINK_PATHS.tabs.mint.segment },
            options: () => ({
                title: i18next.t('tabs.mint'),
                tabBarIcon: ({ color }) => (
                    <Icon icon={Flame32} size={28} style={{ tintColor: color }} />
                )
            })
        },
        SafetyScreen: {
            screen: SafetyScreen,
            options: () => ({
                title: i18next.t('tabs.safety'),
                tabBarIcon: ({ color }) => (
                    <Icon icon={ShieldExclamationmark28} style={{ tintColor: color }} />
                )
            })
        }
    },
    screenOptions: {
        lazy: false,
        headerShown: false,
        tabBarStyle: {
            paddingHorizontal: 16,
            marginBottom: 8
        },
        tabBarLabelStyle: {
            fontSize: 11,
            lineHeight: 16,
            fontWeight: '600'
        }
    },
    tabBar: props => <TabBar {...props} />
});

const tabScreenNames = Object.keys(TabsNavigator.config.screens);

export const tabsInitialState = {
    index: 0,
    routes: tabScreenNames.map(name => ({ name }))
};
