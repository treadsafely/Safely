import type { FC } from 'react';
import { useState } from 'react';

import {
    SecurityCheckCancelledError,
    useErrorToast,
    useSecurityCheck,
    useTranslate
} from '@safely/ux';
import { SecuritySettings } from '@safely/web-ui';

import { useLockScreen } from '../app-lock';
import { biometryTexts, useBiometryQuery, useSetBiometryEnabled } from '../biometry';
import { ChangePasscodeFlow } from '../passcode';
import { secretStoreNotice } from '../secret-store';

export const SecuritySection: FC = () => {
    const t = useTranslate();
    const errorToast = useErrorToast({});
    const check = useSecurityCheck();

    const lockScreen = useLockScreen();
    const { data: biometry } = useBiometryQuery();
    const { mutate: setBiometryEnabled } = useSetBiometryEnabled();

    const [isChangingPasscode, setIsChangingPasscode] = useState(false);

    const guarded = async (title: string, run: () => Promise<void> | void): Promise<void> => {
        try {
            await check({ title });
            await run();
        } catch (error) {
            if (!(error instanceof SecurityCheckCancelledError)) {
                errorToast(error);
            }
        }
    };

    return (
        <>
            <SecuritySettings
                isLockScreenEnabled={lockScreen.isEnabled}
                biometry={
                    biometry?.isAvailable
                        ? {
                              title: t(biometryTexts.title),
                              description: t(biometryTexts.description),
                              isEnabled: biometry.isEnabled,
                              onToggle: isEnabled =>
                                  void guarded(t('passcode.verify.title'), () =>
                                      setBiometryEnabled(isEnabled)
                                  )
                          }
                        : undefined
                }
                notice={
                    secretStoreNotice === null
                        ? undefined
                        : {
                              title: t(secretStoreNotice.title),
                              description: t(secretStoreNotice.description)
                          }
                }
                onToggleLockScreen={isEnabled =>
                    void guarded(t('passcode.verify.title'), () => lockScreen.setEnabled(isEnabled))
                }
                onChangePasscode={() =>
                    void guarded(t('changePasscode.verify.title'), () =>
                        setIsChangingPasscode(true)
                    )
                }
            />

            {isChangingPasscode && (
                <ChangePasscodeFlow onDone={() => setIsChangingPasscode(false)} />
            )}
        </>
    );
};
