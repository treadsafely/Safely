import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useDateFormatter } from '@safely/ux';

import {
    forecastMint,
    MintNodeLogo,
    useFlameMint,
    useMintFormat,
    type MintStatus
} from '@mobile/entities/flame-mint';
import { Badge, Button, List, TableCell, Text } from '@mobile/shared/ui';

import { styles } from './MintStatusCard.styles';

const UNTIL_FORMAT: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
};

const STATUS_BADGE: Record<
    MintStatus,
    { key: string; type: ComponentProps<typeof Badge>['type'] }
> = {
    unavailable: { key: 'mint.status.unavailable', type: 'neutral' },
    none: { key: 'mint.status.none', type: 'neutral' },
    active: { key: 'mint.status.active', type: 'success' },
    stalled: { key: 'mint.status.stalled', type: 'warning' },
    stopped: { key: 'mint.status.stopped', type: 'warning' }
};

type MintStatusCardProps = {
    onStart: () => void;
    onManage: () => void;
    onStop: () => void;
};

export const MintStatusCard = (props: MintStatusCardProps) => {
    const { onStart, onManage, onStop } = props;
    const { t } = useTranslation();
    const mint = useFlameMint();
    const format = useMintFormat();
    const badge = STATUS_BADGE[mint.status];

    return (
        <List style={styles.container}>
            <View style={styles.titleRow}>
                <List.Title>{t('mint.status.title')}</List.Title>
                <Badge type={badge.type} isUppercase style={styles.badge}>
                    {t(badge.key)}
                </Badge>
            </View>
            {mint.status === 'none' && (
                <Text variant="bodyM" color="secondary" style={styles.description}>
                    {t('mint.status.description')}
                </Text>
            )}
            {mint.status === 'stalled' && (
                <Text variant="bodyM" color="secondary" style={styles.description}>
                    {t('mint.status.stalledDescription')}
                </Text>
            )}
            {mint.status === 'unavailable' && (
                <Text variant="bodyM" color="secondary" style={styles.description}>
                    {t('mint.status.unavailableDescription')}
                </Text>
            )}
            <List.Group withoutBottomMargin>
                <TableCell columnDivider rowDivider={mint.activeCommitment !== null}>
                    <TableCell.Column>
                        <TableCell.Label>{t('mint.stats.minted')}</TableCell.Label>
                        <Text variant="labelL" monospace numberOfLines={1}>
                            {format.flame(mint.stats.mintedFlame)}
                        </Text>
                    </TableCell.Column>
                    {mint.status === 'none' || mint.status === 'unavailable' ? (
                        <TableCell.Column>
                            <TableCell.Label>{t('mint.stats.currentPrice')}</TableCell.Label>
                            <Text variant="labelL" monospace numberOfLines={1}>
                                {format.price(mint.currentPriceSats)}
                            </Text>
                        </TableCell.Column>
                    ) : (
                        <TableCell.Column>
                            <TableCell.Label>{t('mint.stats.averagePrice')}</TableCell.Label>
                            <Text variant="labelL" monospace numberOfLines={1}>
                                {format.price(mint.stats.averagePriceSats)}
                            </Text>
                        </TableCell.Column>
                    )}
                </TableCell>
                {mint.activeCommitment && <MintSchedule />}
            </List.Group>
            <MintActions
                status={mint.status}
                isLoading={mint.isLoading}
                onStart={onStart}
                onManage={onManage}
                onStop={onStop}
            />
        </List>
    );
};

const MintSchedule = () => {
    const { t } = useTranslation();
    const mint = useFlameMint();
    const format = useMintFormat();
    const dateFormatter = useDateFormatter(UNTIL_FORMAT);

    if (!mint.plan) return null;

    const node = mint.nodes.find(item => item.btcAddress === mint.plan?.nodeBtcAddress);
    const forecast = forecastMint({
        reserveBtc: mint.reserveBtc,
        burnPerDayBtc: mint.plan.burnPerDayBtc,
        durationBlocks: mint.plan.durationBlocks,
        priceSats: mint.currentPriceSats,
        feeRates: mint.feeRates,
        now: Date.now()
    });

    return (
        <>
            <TableCell columnDivider>
                <TableCell.Column>
                    <TableCell.Label>{t('mint.stats.burnRate')}</TableCell.Label>
                    <TableCell.Value monospace>
                        {t('mint.perDay', { value: format.btc(mint.plan.burnPerDayBtc) })}
                    </TableCell.Value>
                </TableCell.Column>
                <TableCell.Column>
                    <TableCell.Label>{t('mint.stats.reserve')}</TableCell.Label>
                    <TableCell.Value monospace>{format.btc(mint.reserveBtc)}</TableCell.Value>
                </TableCell.Column>
            </TableCell>
            {forecast && mint.status === 'active' && (
                <TableCell>
                    <TableCell.Column leading>
                        <TableCell.Label>{t('mint.stats.lasts')}</TableCell.Label>
                    </TableCell.Column>
                    <TableCell.Column style={styles.trailingColumn}>
                        <TableCell.Value>
                            {t('mint.days', { count: forecast.days })}
                        </TableCell.Value>
                        <TableCell.Label color="tertiary">
                            {t('mint.until', { date: dateFormatter.format(forecast.endsAt) })}
                        </TableCell.Label>
                    </TableCell.Column>
                </TableCell>
            )}
            {node && (
                <TableCell>
                    <TableCell.Column leading>
                        <TableCell.Label>{t('mint.stats.node')}</TableCell.Label>
                    </TableCell.Column>
                    <View style={styles.nodeValue}>
                        <MintNodeLogo node={node} size={20} />
                        <TableCell.Value>{node.name}</TableCell.Value>
                    </View>
                </TableCell>
            )}
        </>
    );
};

type MintActionsProps = MintStatusCardProps & {
    status: MintStatus;
    isLoading: boolean;
};

const MintActions = (props: MintActionsProps) => {
    const { status, isLoading, onStart, onManage, onStop } = props;
    const { t } = useTranslation();

    if (status === 'unavailable' || isLoading) return null;

    if (status !== 'active' && status !== 'stalled') {
        return (
            <View style={styles.actions}>
                <Button type="primary" style={styles.action} onPress={onStart}>
                    {t('mint.actions.start')}
                </Button>
            </View>
        );
    }

    return (
        <View style={styles.actions}>
            <Button type="secondary" style={styles.action} onPress={onManage}>
                {t('mint.actions.manage')}
            </Button>
            <Button type="destructive" style={styles.action} onPress={onStop}>
                {t('mint.actions.stop')}
            </Button>
        </View>
    );
};
