import type { BtcNetwork, FlameMintConfig } from '@safely/core';

import { useBootConfig } from './useBootConfig';

export function useFlameMintConfig(network: BtcNetwork | undefined): FlameMintConfig | null {
    const { blockchains } = useBootConfig();

    return (network && blockchains.flame?.[network]?.mint) ?? null;
}
