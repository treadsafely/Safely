import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { BTC_ASSET } from '@safely/core';
import { useActiveFiat, useActiveWalletMeta, useMainnetRate, useNumberFormatter } from '@safely/ux';

import {
    forecastMint,
    MintNodeLogo,
    networkFeePerDayBtc,
    useFlameMint,
    useMintFormat,
    type MintPlan
} from '@mobile/entities/flame-mint';
import { PortfolioName } from '@mobile/entities/portfolio';
import { List, Text, TransactionCell } from '@mobile/shared/ui';

import { styles } from './MintConfirmationDetails.styles';

const WRAPPED_TITLE = { numberOfLines: 0 };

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

    const node = mint.nodes.find(item => item.btcAddress === plan.nodeBtcAddress);
    const forecast = forecastMint({
        reserveBtc: mint.availableBtc,
        burnPerDayBtc: plan.burnPerDayBtc,
        durationBlocks: plan.durationBlocks,
        priceSats: mint.currentPriceSats,
        feeRates: mint.feeRates,
        now: Date.now()
    });

    const fiatOf = (btc: number) =>
        rate &&
        formatter.formatFiat(rate.times(btc), {
            currencyDisplay: 'code',
            currency: fiat.id.symbol
        });
    const networkFee = mint.feeRates && networkFeePerDayBtc(mint.feeRates, plan.durationBlocks);

    return (
        <List style={styles.list}>
            <List.Group style={styles.group}>
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
                    title={t('mint.confirm.wallet')}
                    value={
                        <PortfolioName meta={walletMeta} size={12} gap={6} fontVariant="bodyM" />
                    }
                />
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
                    title={t('mint.confirm.node')}
                    value={
                        <View style={styles.node}>
                            {node && <MintNodeLogo node={node} size={20} />}
                            <Text variant="bodyM" numberOfLines={1}>
                                {node?.name ?? plan.nodeBtcAddress}
                            </Text>
                        </View>
                    }
                />
            </List.Group>
            <List.Group style={styles.group}>
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
                    title={t('mint.confirm.burnPerDay')}
                    value={format.btc(plan.burnPerDayBtc)}
                    subvalue={fiatOf(plan.burnPerDayBtc) ?? undefined}
                />
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
                    title={t('mint.confirm.networkFeePerDay')}
                    value={networkFee === null ? '—' : format.btc(networkFee)}
                    subvalue={networkFee === null ? undefined : (fiatOf(networkFee) ?? undefined)}
                />
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
                    title={t('mint.setup.duration')}
                    value={forecast ? t('mint.days', { count: forecast.days }) : '—'}
                />
                <TransactionCell
                    titleProps={WRAPPED_TITLE}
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
