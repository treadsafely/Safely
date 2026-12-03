import type { FC } from 'react';
import { useState } from 'react';

import { useBootConfig, useLinking, useTranslate } from '@safely/ux';
import Lock56 from '@safely/ux/assets/icons/56/lock-56.svg?react';

import { acknowledgementStyles, learnMoreStyles } from './SecretStoreConsentPage.styles';
import { Button, Checkbox, NoticeScreen, Text } from '../../shared';

export type SecretStoreConsentPageProps = {
    onContinue: () => void;
};

export const SecretStoreConsentPage: FC<SecretStoreConsentPageProps> = ({ onContinue }) => {
    const t = useTranslate();
    const { openURL } = useLinking();
    const learnMoreUrl = useBootConfig().references.windows_hello_learn_more_url;
    const [isAcknowledged, setIsAcknowledged] = useState(false);

    return (
        <NoticeScreen
            icon={Lock56}
            title={t('secretStore.consent.title')}
            description={
                <>
                    {t('secretStore.consent.description')}
                    {learnMoreUrl !== undefined && (
                        <>
                            {' '}
                            <button
                                type="button"
                                className={learnMoreStyles}
                                onClick={() => void openURL(learnMoreUrl)}
                            >
                                {t('secretStore.consent.learnMore')}
                            </button>
                        </>
                    )}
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
