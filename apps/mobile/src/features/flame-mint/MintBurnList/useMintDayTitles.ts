import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { useDateFormatter } from '@safely/ux';

import type { DayTitles } from './group-mint-history';

export function useMintDayTitles(): DayTitles {
    const { t } = useTranslation();
    const dayFormatter = useDateFormatter();

    return useMemo(
        () => ({
            today: t('dateGroups.today'),
            yesterday: t('dateGroups.yesterday'),
            formatDay: date => dayFormatter({ day: 'numeric', month: 'long' }).format(date)
        }),
        [t, dayFormatter]
    );
}
