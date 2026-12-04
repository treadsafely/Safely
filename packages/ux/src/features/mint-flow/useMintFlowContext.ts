import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type { BtcApi, BtcApiUtxo, FlameMintApi } from '@safely/core';
import {
    BtcNetwork,
    FlameMintCommitmentBuilder,
    UnspecifiedFlameMintBurnScriptEncoder
} from '@safely/core';

import { MintUnavailableError } from './errors';
import type { ActiveMintWallet } from '../../entities';
import {
    btcUtxoKeys,
    flameMintKeys,
    mintReserveUtxosQueryOptions,
    useActiveFlameMintApi,
    useActiveMintWallet
} from '../../entities';
import { useBtcApi } from '../../shared';

const burnScriptEncoder = new UnspecifiedFlameMintBurnScriptEncoder();

export type MintFlowContext = {
    api: FlameMintApi;
    btcApi: BtcApi;
    mintWallet: ActiveMintWallet;
    builder: FlameMintCommitmentBuilder;
    getReserveUtxos(): Promise<BtcApiUtxo[]>;
    invalidate(): Promise<void>;
};

export function useMintFlowContext(): () => MintFlowContext {
    const api = useActiveFlameMintApi();
    const mintWallet = useActiveMintWallet();
    const btcApi = useBtcApi(mintWallet?.wallet.network ?? BtcNetwork.MAINNET);
    const queryClient = useQueryClient();

    const builder = useMemo(
        () => mintWallet && new FlameMintCommitmentBuilder(mintWallet.wallet, burnScriptEncoder),
        [mintWallet]
    );

    return useCallback(() => {
        if (!api || !mintWallet || !builder) {
            throw new MintUnavailableError('minting needs a software wallet and the mint service');
        }

        const invalidate = async () => {
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: flameMintKeys.toKey() }),
                queryClient.invalidateQueries({
                    queryKey: btcUtxoKeys.wallet(mintWallet.wallet).toKey()
                })
            ]);
        };

        const getReserveUtxos = () =>
            queryClient.fetchQuery({
                ...mintReserveUtxosQueryOptions(btcApi, mintWallet, builder.reserveAddress),
                // a cached reserve may already be spent by a tx this device has not seen yet
                staleTime: 0
            });

        return { api, btcApi, mintWallet, builder, getReserveUtxos, invalidate };
    }, [api, btcApi, mintWallet, builder, queryClient]);
}
