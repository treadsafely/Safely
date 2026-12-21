import { useMemo } from 'react';

import type { BtcNetwork, RequestSigner } from '@safely/core';
import { FlameMintApi } from '@safely/core';

import { useFlameMintConfig } from './useFlameMintConfig';
import { useAppContext } from '../providers';

export function useFlameMintApi(
    network: BtcNetwork | undefined,
    signer: RequestSigner | null
): FlameMintApi | null {
    const { logger } = useAppContext();

    const baseUrl = useFlameMintConfig(network)?.api_url;

    return useMemo(
        () => (baseUrl && signer ? new FlameMintApi({ baseUrl, logger, signer }) : null),
        [baseUrl, logger, signer]
    );
}
