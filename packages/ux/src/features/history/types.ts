import type { BtcActivityItem } from '../../entities';
import type { ActivityCounterparty } from '../activity-display';

export type ActivityRowView<TActivity = BtcActivityItem> = {
    key: string;
    activity: TActivity;
    title: string;
    amountSign: '+' | '−' | null;
    formattedValue: string;
    valueTone: 'primary' | 'accentGreen';
    formattedFiat: string | null;
    timestampLabel: string | null;
    isPending: boolean;
    counterparty: ActivityCounterparty;
    note?: string | null;
};

export type HistoryGroupView<TActivity = BtcActivityItem> = {
    key: string;
    title: string;
    rows: ActivityRowView<TActivity>[];
};
