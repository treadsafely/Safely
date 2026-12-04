import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import type {
    BtcApi,
    BtcApiUtxo,
    BtcAsset,
    BtcTxChainOutpoint,
    CryptoAssetAmount
} from '@safely/core';
import { BtcAssetAmount, BtcNetwork, deriveFlameMintReserveAddress } from '@safely/core';

import type { ActiveMintWallet } from './api';
import { useActiveMintWallet } from './api';
import { flameMintKeys } from './keys';
import { QUERIES_REFETCH_INTERVAL, useBtcApi } from '../../shared';

export type MintReserveBalance = {
    address: string;
    utxos: BtcTxChainOutpoint[];
    total: CryptoAssetAmount<BtcAsset>;
};

export function mintReserveUtxosQueryOptions(
    btcApi: BtcApi,
    mintWallet: ActiveMintWallet,
    reserveAddress: string
) {
    return queryOptions<BtcApiUtxo[]>({
        queryKey: flameMintKeys.reserveUtxos(mintWallet.walletId, reserveAddress).toKey(),
        queryFn: () =>
            btcApi.getUtxos(
                { type: mintWallet.wallet.type, xpub: null, address: reserveAddress },
                true
            )
    });
}

function toReserveBalance(address: string, utxos: BtcApiUtxo[]): MintReserveBalance {
    const outpoints = utxos.map(utxo => ({
        txid: utxo.txid,
        vout: utxo.vout,
        amount: BtcAssetAmount.fromWeiAmount(utxo.value)
    }));
    return {
        address,
        utxos: outpoints,
        total: outpoints.reduce<CryptoAssetAmount<BtcAsset>>(
            (sum, utxo) => sum.add(utxo.amount),
            BtcAssetAmount.fromWeiAmount(0n)
        )
    };
}

export function useMintReserveBalanceQuery() {
    const mintWallet = useActiveMintWallet();
    const reserveAddress = useMemo(
        () => mintWallet && deriveFlameMintReserveAddress(mintWallet.wallet),
        [mintWallet]
    );
    const btcApi = useBtcApi(mintWallet?.wallet.network ?? BtcNetwork.MAINNET);
    const select = useCallback(
        (utxos: BtcApiUtxo[]) => toReserveBalance(reserveAddress ?? '', utxos),
        [reserveAddress]
    );

    const options =
        mintWallet && reserveAddress
            ? mintReserveUtxosQueryOptions(btcApi, mintWallet, reserveAddress)
            : null;

    return useQuery({
        queryKey: options?.queryKey ?? flameMintKeys.reserveUtxos('', '').toKey(),
        queryFn: options?.queryFn ?? skipToken,
        select,
        refetchInterval: QUERIES_REFETCH_INTERVAL.TRANSACTION
    });
}
