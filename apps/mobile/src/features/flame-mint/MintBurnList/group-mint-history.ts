import type { MintHistoryEntry } from '@mobile/entities/flame-mint';

export type MintHistoryGroup = {
    key: string;
    title: string;
    entries: MintHistoryEntry[];
};

export type DayTitles = {
    today: string;
    yesterday: string;
    formatDay: (date: Date) => string;
};

function dayKey(date: Date): string {
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function resolveDayTitle(date: Date, now: number, titles: DayTitles): string {
    const today = new Date(now);
    const yesterday = new Date(now);
    yesterday.setDate(today.getDate() - 1);

    if (dayKey(date) === dayKey(today)) return titles.today;
    if (dayKey(date) === dayKey(yesterday)) return titles.yesterday;
    return titles.formatDay(date);
}

export function groupMintHistoryByDay(
    history: MintHistoryEntry[],
    now: number,
    titles: DayTitles
): MintHistoryGroup[] {
    const resolveTitle = (date: Date) => resolveDayTitle(date, now, titles);

    const groups = new Map<string, MintHistoryGroup>();
    [...history]
        .sort((a, b) => b.timestamp - a.timestamp)
        .forEach(entry => {
            const date = new Date(entry.timestamp);
            const key = dayKey(date);
            const group = groups.get(key) ?? { key, title: resolveTitle(date), entries: [] };
            group.entries.push(entry);
            groups.set(key, group);
        });

    return [...groups.values()];
}
