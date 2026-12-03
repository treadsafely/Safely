import type { FC } from 'react';

import { BTC_ASSET } from '@safely/core';
import type { BtcActivityItem } from '@safely/ux';
import { useBtcHistoryGroups, useBtcHistoryPolling } from '@safely/ux';

import { HistoryTable } from './HistoryTable';
import type { ActivityDirection } from '../../entities';
import { useIsDocumentVisible } from '../../shared';

export type BtcHistoryTableProps = {
    selectedActivityKey?: string;
    onSelectActivity: (activity: BtcActivityItem) => void;
    onReceive: () => void;
    onNewActivity: () => void;
};

const activityKey = (activity: BtcActivityItem): string => activity.key;

const activityTimestamp = (activity: BtcActivityItem): number => activity.timestamp;

const activityDirection = (activity: BtcActivityItem): ActivityDirection =>
    activity.transaction.isInitiator ? 'out' : 'in';

export const BtcHistoryTable: FC<BtcHistoryTableProps> = props => {
    const { selectedActivityKey, onSelectActivity, onReceive, onNewActivity } = props;

    const { groups, fetchNextPage, hasNextPage, isFetchingNextPage } = useBtcHistoryGroups();

    useBtcHistoryPolling({ isEnabled: useIsDocumentVisible(), onNewActivity });

    return (
        <HistoryTable
            groups={groups}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            fetchNextPage={fetchNextPage}
            assetSymbol={BTC_ASSET.symbol}
            selectedActivityKey={selectedActivityKey}
            getActivityKey={activityKey}
            getTimestamp={activityTimestamp}
            getDirection={activityDirection}
            onSelectActivity={onSelectActivity}
            onReceive={onReceive}
        />
    );
};
