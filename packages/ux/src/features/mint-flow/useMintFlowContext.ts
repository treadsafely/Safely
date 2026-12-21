import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type { BtcApi, BtcApiUtxo, FlameMintApi } from '@safely/core';
import { BtcNetwork, FlameMintBurnScriptEncoder, FlameMintCommitmentBuilder } from '@safely/core';

import { MintUnavailableError } from './errors';
import { MintCommitmentRegistrar } from './mint-commitment-registrar';
import type { ActiveMintWallet } from '../../entities';
import {
    btcUtxoKeys,
    flameMintKeys,
    mintReserveUtxosQueryOptions,
    useActiveFlameMintApi,
    useActiveMintWallet
} from '../../entities';
import { useBtcApi, useFlameMintConfig, useLogger } from '../../shared';

export type MintFlowContext = {
    api: FlameMintApi;
    btcApi: BtcApi;
    mintWallet: ActiveMintWallet;
    builder: FlameMintCommitmentBuilder;
    registrar: MintCommitmentRegistrar;
    getReserveUtxos(): Promise<BtcApiUtxo[]>;
    invalidate(): Promise<void>;
};

export function useMintFlowContext(): () => MintFlowContext {
    const api = useActiveFlameMintApi();
    const mintWallet = useActiveMintWallet();
    const btcApi = useBtcApi(mintWallet?.wallet.network ?? BtcNetwork.MAINNET);
    const queryClient = useQueryClient();
    const logger = useLogger('mint-registrar');

    const mintConfig = useFlameMintConfig(mintWallet?.wallet.network);
    const noticeBlocks = mintConfig?.burn_notice_blocks;
    const gapBlocks = mintConfig?.burn_gap_blocks;

    const builder = useMemo(() => {
        if (!mintWallet || noticeBlocks === undefined || gapBlocks === undefined) {
            return null;
        }
        const { wallet } = mintWallet;
        return new FlameMintCommitmentBuilder(
            wallet,
            new FlameMintBurnScriptEncoder(wallet.network, { noticeBlocks, gapBlocks })
        );
    }, [mintWallet, noticeBlocks, gapBlocks]);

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

        const registrar = new MintCommitmentRegistrar(api, logger);

        return { api, btcApi, mintWallet, builder, registrar, getReserveUtxos, invalidate };
    }, [api, btcApi, mintWallet, builder, queryClient, logger]);
}
