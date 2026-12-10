import { useMemo } from 'react';

import type { FlameMintApi, PortfolioBip39, SignableBtcWallet } from '@safely/core';
import { BtcNetwork } from '@safely/core';

import { useFlameMintApi } from '../../shared';
import { useActivePortfolioEntitiesQuery, useActivePortfolioWalletsOrNull } from '../portfolio';
import { useReadOnlyRequestSigner } from '../read-only-credential';

export type ActiveMintWallet = {
    portfolio: PortfolioBip39;
    wallet: SignableBtcWallet;
    walletId: string;
    flameAddress: string;
};

export function useActiveMintWallet(): ActiveMintWallet | null {
    const entities = useActivePortfolioEntitiesQuery().data;
    const flame = useActivePortfolioWalletsOrNull()?.flame ?? null;

    return useMemo(() => {
        if (entities?.type !== 'bip39' || !flame) {
            return null;
        }
        return {
            portfolio: entities.portfolio,
            wallet: entities.btcWallet,
            walletId: entities.btcWallet.id.toString(),
            flameAddress: flame.receivingAddress
        };
    }, [entities, flame]);
}

export function useIsMintAvailable(): boolean {
    return useActiveMintWallet() !== null;
}

export function useActiveFlameMintApi(): FlameMintApi | null {
    const mintWallet = useActiveMintWallet();
    const signer = useReadOnlyRequestSigner() ?? null;

    return useFlameMintApi(mintWallet?.wallet.network ?? BtcNetwork.MAINNET, signer);
}
