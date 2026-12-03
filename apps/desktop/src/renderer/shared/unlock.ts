import type { DesktopOs } from '../platform';
import { platform } from '../platform';

export type Unlock = 'appPasscode' | 'deviceCredential';

const UNLOCKS = {
    darwin: 'appPasscode',
    win32: 'deviceCredential',
    other: 'appPasscode'
} as const satisfies Record<DesktopOs, Unlock>;

export const unlock: Unlock = UNLOCKS[platform.os];
