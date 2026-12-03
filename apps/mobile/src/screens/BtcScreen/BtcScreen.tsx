import { useNavigation } from '@react-navigation/core';
import { useCallback } from 'react';
import { useUnistyles } from 'react-native-unistyles';

import { BTC_ASSET } from '@safely/core';
import type { BtcActivityItem } from '@safely/ux';
import {
    useActiveBtcRatedAmount,
    useActivePortfolio,
    useActivePortfolioWalletsOrNull,
    useActivePortfolioNetworkBadge,
    useBtcReceiveInfo
} from '@safely/ux';

import {
    AssetHistoryHeader,
    AssetHistoryListHeader,
    AssetHistoryScreen,
    BtcHistoryList,
    useHistoryScroll
} from '@mobile/features/history';
import { HomeActions } from '@mobile/features/home';

const BtcContent = () => {
    const navigation = useNavigation();
    const portfolio = useActivePortfolio();
    const { theme } = useUnistyles();
    const scroll = useHistoryScroll();
    const networkBadge = useActivePortfolioNetworkBadge();
    const { displayAddress } = useBtcReceiveInfo();
    const { data: ratedAmount } = useActiveBtcRatedAmount();

    const onNavigateToActivityItem = useCallback(
        (activity: BtcActivityItem) => {
            navigation.navigate('BtcTransactionScreen', { activity });
        },
        [navigation]
    );

    return (
        <>
            <AssetHistoryHeader
                asset={BTC_ASSET}
                networkBadge={networkBadge}
                address={displayAddress}
                scroll={scroll}
            />
            <BtcHistoryList
                key={portfolio.id.toString()}
                scroll={scroll}
                header={
                    <AssetHistoryListHeader
                        gradientColor={theme.colors.brand.bitcoin}
                        asset={BTC_ASSET}
                        ratedAmount={ratedAmount}
                        actions={<HomeActions />}
                        scroll={scroll}
                    />
                }
                onNavigateToActivityItem={onNavigateToActivityItem}
            />
        </>
    );
};

export const BtcScreen = () => (
    <AssetHistoryScreen hasChain={Boolean(useActivePortfolioWalletsOrNull()?.btc)}>
        <BtcContent />
    </AssetHistoryScreen>
);
