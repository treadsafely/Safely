import {
    AccountLinkState,
    useAccountLinkState,
    useBetaFeedWatched,
    useIsAttentionRequired
} from '@safely/ux';

export type IndicatorTone = 'alert' | 'warning';

function resolveSafetyTone(linkState: AccountLinkState, isAttentionRequired: boolean) {
    if (isAttentionRequired) return 'alert';
    if (linkState !== AccountLinkState.PROTECTED) return 'warning';
    return null;
}

export function useSettingsIndicators(): {
    safety: IndicatorTone | null;
    updates: IndicatorTone | null;
} {
    const linkState = useAccountLinkState();
    const isAttentionRequired = useIsAttentionRequired();
    const { shouldShowBadge } = useBetaFeedWatched();

    return {
        safety: resolveSafetyTone(linkState, isAttentionRequired),
        updates: shouldShowBadge ? 'alert' : null
    };
}
