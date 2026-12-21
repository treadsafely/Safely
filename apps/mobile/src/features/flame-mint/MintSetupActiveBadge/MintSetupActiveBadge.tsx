import { useTranslation } from 'react-i18next';

import type { MintSetup } from '@mobile/entities/flame-mint';
import { Badge } from '@mobile/shared/ui';

type MintSetupActiveBadgeProps = {
    setup: MintSetup;
};

export const MintSetupActiveBadge = (props: MintSetupActiveBadgeProps) => {
    const { t } = useTranslation();

    if (props.setup.endedAt !== null) return null;

    if (props.setup.status === 'stalled') {
        return <Badge type="warning">{t('mint.status.stalled').toLocaleUpperCase()}</Badge>;
    }

    return <Badge type="success">{t('mint.setups.active').toLocaleUpperCase()}</Badge>;
};
