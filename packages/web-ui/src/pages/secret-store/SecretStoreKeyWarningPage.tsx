import type { FC } from 'react';

import { useTranslate } from '@safely/ux';
import Lock56 from '@safely/ux/assets/icons/56/lock-56.svg?react';

import { SecretStoreLearnMore } from './SecretStoreLearnMore';
import { Button, NoticeScreen } from '../../shared';

export type SecretStoreKeyWarningPageProps = {
    onContinue: () => void;
};

export const SecretStoreKeyWarningPage: FC<SecretStoreKeyWarningPageProps> = ({ onContinue }) => {
    const t = useTranslate();

    return (
        <NoticeScreen
            icon={Lock56}
            title={t('secretStore.keyWarning.title')}
            description={
                <>
                    {t('secretStore.keyWarning.description')}
                    <SecretStoreLearnMore />
                </>
            }
            actions={
                <Button variant="primary" isFullWidth onClick={onContinue}>
                    {t('common.continue')}
                </Button>
            }
        />
    );
};
