import type { FC } from 'react';

import { useBootConfig, useLinking, useTranslate } from '@safely/ux';

import { learnMoreStyles } from './SecretStoreLearnMore.styles';

export const SecretStoreLearnMore: FC = () => {
    const t = useTranslate();
    const { openURL } = useLinking();
    const learnMoreUrl = useBootConfig().references.windows_hello_learn_more_url;

    if (learnMoreUrl === undefined) {
        return null;
    }

    return (
        <>
            {' '}
            <button
                type="button"
                className={learnMoreStyles}
                onClick={() => void openURL(learnMoreUrl)}
            >
                {t('secretStore.learnMore')}
            </button>
        </>
    );
};
