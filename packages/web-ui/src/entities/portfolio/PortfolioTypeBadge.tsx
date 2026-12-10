import type { FC } from 'react';

import { PortfolioType } from '@safely/core';
import { useTranslate } from '@safely/ux';

import { Badge } from '../../shared';

const TYPE_BADGE_KEYS: Partial<Record<PortfolioType, string>> = {
    [PortfolioType.WATCH_ONLY]: 'portfolio.watchOnly',
    [PortfolioType.LEDGER]: 'portfolio.ledger'
};

export type PortfolioTypeBadgeProps = {
    type: PortfolioType;
    tone?: 'neutral' | 'warning';
};

export const PortfolioTypeBadge: FC<PortfolioTypeBadgeProps> = props => {
    const { type, tone = 'neutral' } = props;

    const t = useTranslate();
    const labelKey = TYPE_BADGE_KEYS[type];

    if (!labelKey) {
        return null;
    }

    return (
        <Badge tone={tone} isUppercase>
            {t(labelKey)}
        </Badge>
    );
};
