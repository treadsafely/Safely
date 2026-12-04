import { useMemo } from 'react';

import type { BtcNetwork, RequestSigner } from '@safely/core';
import { FlameMintApi } from '@safely/core';

import { useBootConfig } from './useBootConfig';
import { useAppContext } from '../providers';

export function useFlameMintApi(
    network: BtcNetwork | undefined,
    signer: RequestSigner | null
): FlameMintApi | null {
    const { blockchains } = useBootConfig();
    const { logger } = useAppContext();

    const baseUrl = network ? blockchains.flame?.[network]?.mint?.api_url : undefined;

    return useMemo(
        () => (baseUrl && signer ? new FlameMintApi({ baseUrl, logger, signer }) : null),
        [baseUrl, logger, signer]
    );
}
