import { useBetaFeedWatched } from '@safely/ux';

export type IndicatorTone = 'alert' | 'warning';

export function useSettingsIndicators(): {
    updates: IndicatorTone | null;
} {
    const { shouldShowBadge } = useBetaFeedWatched();

    return {
        updates: shouldShowBadge ? 'alert' : null
    };
}
