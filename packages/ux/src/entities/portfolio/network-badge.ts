import type { Portfolio } from '@safely/core';
import { PortfolioNetworkType } from '@safely/core';

import { useActivePortfolioEntitiesQuery } from './portfolios';

export type PortfolioNetworkBadge = {
    labelKey: string;
};

const NETWORK_BADGES = {
    testnet: { labelKey: 'portfolio.testnet' }
} as const satisfies Record<string, PortfolioNetworkBadge>;

export function resolvePortfolioNetworkBadge(
    portfolio: Partial<Pick<Portfolio, 'networkType'>>
): PortfolioNetworkBadge | null {
    if (portfolio.networkType === PortfolioNetworkType.TESTNET) {
        return NETWORK_BADGES.testnet;
    }

    return null;
}

export function useActivePortfolioNetworkBadge(): PortfolioNetworkBadge | null {
    const portfolio = useActivePortfolioEntitiesQuery().data?.portfolio;

    return portfolio ? resolvePortfolioNetworkBadge(portfolio) : null;
}
