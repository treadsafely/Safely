import type { DesktopOs } from '../../platform';
import { platform } from '../../platform';

const BIOMETRY_TEXTS = {
    darwin: {
        title: 'biometry.fingerprint.ios.title',
        description: 'biometry.fingerprint.ios.description',
        reason: 'biometry.reason'
    },
    win32: {
        title: 'biometry.hello.title',
        description: 'biometry.hello.description',
        reason: 'biometry.presence'
    }
} as const satisfies Record<DesktopOs, { title: string; description: string; reason: string }>;

export const biometryTexts = BIOMETRY_TEXTS[platform.os];
