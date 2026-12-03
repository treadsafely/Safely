import type { DesktopOs } from '../platform';
import { platform } from '../platform';

export type RootFactor = 'appPasscode' | 'deviceCredential';

const ROOT_FACTORS = {
    darwin: 'appPasscode',
    win32: 'deviceCredential'
} as const satisfies Record<DesktopOs, RootFactor>;

export const rootFactor: RootFactor = ROOT_FACTORS[platform.os];
