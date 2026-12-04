import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useDateFormatter } from '@safely/ux';

import type { MintSetup } from '@mobile/entities/flame-mint';

const DAY_FORMAT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };

export function useMintSetupPeriodLabel() {
    const { t } = useTranslation();
    const dateFormatter = useDateFormatter(DAY_FORMAT);

    return useCallback(
        (setup: MintSetup) => {
            const from = dateFormatter.format(setup.startedAt);
            if (setup.endedAt === null) return t('mint.setups.since', { date: from });
            return t('mint.setups.range', { from, to: dateFormatter.format(setup.endedAt) });
        },
        [t, dateFormatter]
    );
}
