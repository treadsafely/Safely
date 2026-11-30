import type { DesktopOs } from '../../platform';
import { platform } from '../../platform';

const SECRET_STORE_NOTICE = {
    darwin: null,
    win32: {
        title: 'secretStore.consent.warning.title',
        description: 'secretStore.consent.warning.description'
    },
    other: null
} as const satisfies Record<DesktopOs, { title: string; description: string } | null>;

export const secretStoreNotice = SECRET_STORE_NOTICE[platform.os];
