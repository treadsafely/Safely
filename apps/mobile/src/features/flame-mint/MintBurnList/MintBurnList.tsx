import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { SPACE } from '@safely/core';
import { useDateFormatter, useMintNodeList } from '@safely/ux';

import {
    NO_VALUE,
    useMintFormat,
    type MintHistoryEntry,
    type MintNode
} from '@mobile/entities/flame-mint';
import { Button, Cell, List, Text } from '@mobile/shared/ui';

import { groupMintHistoryByDay, type MintHistoryGroup } from './group-mint-history';
import { styles } from './MintBurnList.styles';
import { useMintDayTitles } from './useMintDayTitles';

const TIME_FORMAT: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

type MintBurnListProps = {
    entries: MintHistoryEntry[];
    hasMore: boolean;
    isLoadingMore: boolean;
    onLoadMore: () => void;
};

export const MintBurnList = (props: MintBurnListProps) => {
    const { entries, hasMore, isLoadingMore, onLoadMore } = props;
    const { t } = useTranslation();
    const nodes = useMintNodeList();
    const dayTitles = useMintDayTitles();

    const groups = useMemo(
        () => groupMintHistoryByDay(entries, Date.now(), dayTitles),
        [entries, dayTitles]
    );

    return (
        <>
            {groups.map(group => (
                <MintBurnGroup key={group.key} group={group} nodes={nodes} />
            ))}
            {hasMore && (
                <Button
                    type="secondary"
                    style={styles.loadMore}
                    isLoading={isLoadingMore}
                    onPress={onLoadMore}
                >
                    {t('mint.history.loadMore')}
                </Button>
            )}
        </>
    );
};

type MintBurnGroupProps = {
    group: MintHistoryGroup;
    nodes: MintNode[];
};

const MintBurnGroup = (props: MintBurnGroupProps) => {
    const { group, nodes } = props;

    return (
        <View>
            <View style={styles.groupTitle}>
                <Text color="primary" variant="labelM" textTransform="capitalize">
                    {group.title}
                </Text>
            </View>
            <List.Group variant="separated" withoutBottomMargin>
                {group.entries.map(entry => (
                    <MintBurnItem
                        key={entry.id}
                        entry={entry}
                        node={nodes.find(node => node.btcAddress === entry.nodeBtcAddress)}
                    />
                ))}
            </List.Group>
        </View>
    );
};

type MintBurnItemProps = {
    entry: MintHistoryEntry;
    node: MintNode | undefined;
};

const MintBurnItem = (props: MintBurnItemProps) => {
    const { entry, node } = props;
    const { t } = useTranslation();
    const format = useMintFormat();
    const timeFormatter = useDateFormatter(TIME_FORMAT);

    return (
        <Cell containerStyle={styles.item} showDivider={false}>
            <Cell.Content>
                <Cell.Row>
                    <View style={styles.titleWithTimestamp}>
                        <Cell.Title>{t('mint.history.item')}</Cell.Title>
                        <Text color="tertiary" style={styles.timestamp}>
                            {timeFormatter.format(entry.timestamp)}
                        </Text>
                    </View>
                    <Cell.Value color="accentGreen">
                        {entry.mintedFlame === null
                            ? NO_VALUE
                            : `+${SPACE.THSP}${format.flame(entry.mintedFlame)}`}
                    </Cell.Value>
                </Cell.Row>
                <Cell.Row>
                    <Cell.Subtitle color="secondary">
                        {node
                            ? `${node.name} · ${format.price(entry.priceSats)}`
                            : format.price(entry.priceSats)}
                    </Cell.Subtitle>
                    <Cell.Subvalue>{`−${SPACE.THSP}${format.btc(entry.burnedBtc)}`}</Cell.Subvalue>
                </Cell.Row>
            </Cell.Content>
        </Cell>
    );
};
