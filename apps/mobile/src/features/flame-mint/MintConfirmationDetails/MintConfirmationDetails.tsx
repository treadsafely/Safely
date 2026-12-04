import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { BTC_ASSET } from '@safely/core';
import { useActiveFiat, useActiveWalletMeta, useMainnetRate, useNumberFormatter } from '@safely/ux';

import {
    forecastMint,
    MintNodeLogo,
    useFlameMint,
    useMintFormat,
    type MintPlan
} from '@mobile/entities/flame-mint';
import { PortfolioName } from '@mobile/entities/portfolio';
import { List, Text, TransactionCell } from '@mobile/shared/ui';

import { styles } from './MintConfirmationDetails.styles';

type MintConfirmationDetailsProps = {
    plan: MintPlan;
};

export const MintConfirmationDetails = (props: MintConfirmationDetailsProps) => {
    const { plan } = props;
    const { t } = useTranslation();
    const mint = useFlameMint();
    const format = useMintFormat();
    const formatter = useNumberFormatter();
    const fiat = useActiveFiat();
    const walletMeta = useActiveWalletMeta();
    const rate = useMainnetRate(BTC_ASSET).data?.value ?? null;

    const node = mint.nodes.find(item => item.id === plan.nodeId) ?? mint.nodes[0];
    const forecast = forecastMint({
        reserveBtc: mint.reserveBtc,
        burnPerDayBtc: plan.burnPerDayBtc,
        priceSats: mint.currentPriceSats,
        commissionPercent: node.commissionPercent,
        now: Date.now()
    });

    const feePerDayBtc = (plan.burnPerDayBtc * node.commissionPercent) / 100;

    const burnFiat =
        rate &&
        formatter.formatFiat(rate.times(plan.burnPerDayBtc), {
            currencyDisplay: 'code',
            currency: fiat.id.symbol
        });

    return (
        <List style={styles.list}>
            <List.Group style={styles.group}>
                <TransactionCell
                    title={t('mint.confirm.wallet')}
                    value={
                        <PortfolioName meta={walletMeta} size={12} gap={6} fontVariant="bodyM" />
                    }
                />
                <TransactionCell
                    title={t('mint.confirm.node')}
                    value={
                        <View style={styles.node}>
                            <MintNodeLogo node={node} size={20} />
                            <Text variant="bodyM" numberOfLines={1}>
                                {node.name}
                            </Text>
                        </View>
                    }
                />
            </List.Group>
            <List.Group style={styles.group}>
                <TransactionCell
                    title={t('mint.confirm.burnPerDay')}
                    value={format.btc(plan.burnPerDayBtc)}
                    subvalue={burnFiat ?? undefined}
                />
                <TransactionCell
                    title={t('mint.confirm.nodeFee')}
                    value={t('mint.perDay', { value: format.btc(feePerDayBtc) })}
                    subvalue={t('mint.confirm.nodeFeeShare', {
                        value: format.percent(node.commissionPercent)
                    })}
                />
                <TransactionCell
                    title={t('mint.setup.duration')}
                    value={forecast ? t('mint.days', { count: forecast.days }) : '—'}
                />
                <TransactionCell
                    title={t('mint.setup.expected')}
                    value={
                        forecast
                            ? t('mint.approximately', {
                                  value: format.flame(forecast.expectedFlame)
                              })
                            : '—'
                    }
                    showDivider={false}
                />
            </List.Group>
        </List>
    );
};
