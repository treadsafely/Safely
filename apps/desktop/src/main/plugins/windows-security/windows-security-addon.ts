import { createRequire } from 'node:module';
import path from 'node:path';

import type { WindowsSecurity } from './types';
import { mainLogger } from '../../logger';

export function loadWindowsSecurity(): WindowsSecurity {
    let addon: WindowsSecurity | null = null;

    try {
        addon = createRequire(__filename)(
            path.join(process.resourcesPath, 'windows-security.node')
        ) as WindowsSecurity;
    } catch {
        addon = null;
    }

    if (!addon) {
        mainLogger.error(
            'The Windows security addon is unavailable — this build stores no secrets'
        );
        process.exit(1);
    }

    return addon;
}
