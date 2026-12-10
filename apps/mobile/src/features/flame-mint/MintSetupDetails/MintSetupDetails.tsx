import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { FLAME_ASSET, SPACE } from '@safely/core';
import { useMintNodeList } from '@safely/ux';

import { AssetLogo } from '@mobile/entities/asset';
import {
    MintNodeLogo,
    useMintFormat,
    useMintHistory,
    type MintSetup,
    mintNodeCommissionPercent
} from '@mobile/entities/flame-mint';
import { List, TableCell, Text } from '@mobile/shared/ui';

import { MintBurnList } from '../MintBurnList';
import { MintSetupActiveBadge } from '../MintSetupActiveBadge';
import { styles } from './MintSetupDetails.styles';

type MintSetupDetailsProps = {
    setup: MintSetup;
};

export const MintSetupDetails = (props: MintSetupDetailsProps) => {
    const { setup } = props;
    const { t } = useTranslation();
    const nodes = useMintNodeList();
    const format = useMintFormat();
    const burns = useMintHistory(setup.id);

    const node = nodes.find(item => item.id === setup.plan.nodeId);
    const commissionPercent = mintNodeCommissionPercent(node);
    const { summary } = setup;

    return (
        <>
            <View style={styles.header}>
                <View style={styles.logo}>
                    <AssetLogo asset={FLAME_ASSET} size="xlarge" />
                </View>
                <View style={styles.amounts}>
                    <Text variant="titleL" textAlign="center">
                        {`+${SPACE.THSP}${format.flame(summary.mintedFlame)}`}
                    </Text>
                    <Text variant="bodyL" color="secondary" textAlign="center">
                        {`−${SPACE.THSP}${format.btc(summary.burnedBtc)}`}
                    </Text>
                </View>
                <MintSetupActiveBadge setup={setup} />
            </View>

            <List style={styles.list}>
                <List.Title>{t('mint.setupDetails.settings')}</List.Title>
                <List.Group withoutBottomMargin>
                    <Row
                        label={t('mint.confirm.burnPerDay')}
                        value={format.btc(setup.plan.burnPerDayBtc)}
                    />
                    <TableCell>
                        <TableCell.Column leading>
                            <TableCell.Label>{t('mint.confirm.node')}</TableCell.Label>
                        </TableCell.Column>
                        <TableCell.Column style={styles.trailingColumn}>
                            {node ? (
                                <View style={styles.node}>
                                    <MintNodeLogo node={node} size={20} />
                                    <TableCell.Value>{node.name}</TableCell.Value>
                                </View>
                            ) : (
                                <TableCell.Value>{setup.plan.nodeId}</TableCell.Value>
                            )}
                        </TableCell.Column>
                    </TableCell>
                    <Row
                        label={t('mint.confirm.nodeFee')}
                        value={t('mint.confirm.nodeFeeShare', {
                            value: format.percent(commissionPercent)
                        })}
                    />
                </List.Group>
            </List>

            <List style={styles.list}>
                <List.Title>{t('mint.setupDetails.results')}</List.Title>
                <List.Group withoutBottomMargin>
                    <Row
                        label={t('mint.setupDetails.burnCount')}
                        value={String(summary.burnCount)}
                    />
                    <Row
                        label={t('mint.setupDetails.burned')}
                        value={format.btc(summary.burnedBtc)}
                    />
                    <Row
                        label={t('mint.setupDetails.nodeFeePaid')}
                        value={format.btc(summary.nodeFeeBtc)}
                    />
                    <Row
                        label={t('mint.stats.averagePrice')}
                        value={format.price(summary.averagePriceSats)}
                    />
                </List.Group>
            </List>

            <View style={styles.list}>
                <List.Title>{t('mint.setupDetails.burnsTitle')}</List.Title>
                {burns.entries.length === 0 && !burns.isLoading ? (
                    <View style={styles.empty}>
                        <Text variant="bodyM" color="tertiary" textAlign="center">
                            {t('mint.setupDetails.noBurns')}
                        </Text>
                    </View>
                ) : (
                    <MintBurnList
                        entries={burns.entries}
                        hasMore={burns.hasNextPage}
                        isLoadingMore={burns.isFetchingNextPage}
                        onLoadMore={burns.fetchNextPage}
                    />
                )}
            </View>
        </>
    );
};

type RowProps = {
    label: string;
    value: string;
};

const Row = (props: RowProps) => (
    <TableCell>
        <TableCell.Column leading>
            <TableCell.Label>{props.label}</TableCell.Label>
        </TableCell.Column>
        <TableCell.Column style={styles.trailingColumn}>
            <TableCell.Value>{props.value}</TableCell.Value>
        </TableCell.Column>
    </TableCell>
);
