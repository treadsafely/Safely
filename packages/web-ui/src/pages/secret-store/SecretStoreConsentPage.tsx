import type { FC } from 'react';
import { useState } from 'react';

import { useTranslate } from '@safely/ux';
import Lock56 from '@safely/ux/assets/icons/56/lock-56.svg?react';

import { acknowledgementStyles } from './SecretStoreConsentPage.styles';
import { SecretStoreLearnMore } from './SecretStoreLearnMore';
import { Button, Checkbox, NoticeScreen, Text } from '../../shared';

export type SecretStoreConsentPageProps = {
    onContinue: () => void;
};

export const SecretStoreConsentPage: FC<SecretStoreConsentPageProps> = ({ onContinue }) => {
    const t = useTranslate();
    const [isAcknowledged, setIsAcknowledged] = useState(false);

    return (
        <NoticeScreen
            icon={Lock56}
            title={t('secretStore.consent.title')}
            description={
                <>
                    {t('secretStore.consent.description')}
                    <SecretStoreLearnMore />
                </>
            }
            notice={
                <label className={acknowledgementStyles}>
                    <Text variant="bodyM">{t('secretStore.consent.acknowledgement')}</Text>
                    <Checkbox checked={isAcknowledged} onCheckedChange={setIsAcknowledged} />
                </label>
            }
            actions={
                <Button
                    variant="primary"
                    isFullWidth
                    disabled={!isAcknowledged}
                    onClick={onContinue}
                >
                    {t('common.continue')}
                </Button>
            }
        />
    );
};
