import { useTranslation } from 'react-i18next';

import type { MintSetup } from '@mobile/entities/flame-mint';
import { Badge } from '@mobile/shared/ui';

type MintSetupActiveBadgeProps = {
    setup: MintSetup;
};

export const MintSetupActiveBadge = (props: MintSetupActiveBadgeProps) => {
    const { t } = useTranslation();

    if (props.setup.endedAt !== null) return null;

    return <Badge type="success">{t('mint.setups.active').toLocaleUpperCase()}</Badge>;
};
