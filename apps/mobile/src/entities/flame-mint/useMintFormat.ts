import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { BTC_ASSET, FLAME_ASSET } from '@safely/core';
import { useNumberFormatter } from '@safely/ux';

export function useMintFormat() {
    const formatter = useNumberFormatter();
    const { t } = useTranslation();

    return useMemo(
        () => ({
            btc: (value: number) => formatter.formatCrypto(value, { symbol: BTC_ASSET.symbol }),
            btcNumber: (value: number) =>
                formatter.formatCrypto(value, {
                    currencyDisplay: 'none',
                    fullPrecision: true,
                    useGrouping: false
                }),
            flame: (value: number) =>
                formatter.formatCrypto(Math.round(value), {
                    symbol: FLAME_ASSET.symbol,
                    useGrouping: true
                }),
            price: (sats: number) =>
                t('mint.satsPerFlame', {
                    value: formatter.formatCrypto(sats, { currencyDisplay: 'none' })
                }),
            percent: (value: number) =>
                formatter.formatCrypto(value, { currencyDisplay: 'none' }) + '%'
        }),
        [formatter, t]
    );
}
