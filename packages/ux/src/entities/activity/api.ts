import type {
    BtcApi,
    BtcApiTx,
    BtcApiTxWithBtcRate,
    BtcAsset,
    BtcWalletReadOnly,
    FiatAsset,
    TransactionFeeCrypto
} from '@safely/core';
import { BTC_ASSET, BtcAssetAmount, Rate, toBig, toBigOrZero } from '@safely/core';

import type { BtcActivityItem, BtcHistoryPage, IBtcHistoryFilters } from './types';

const ON_PAGE_ELEMENTS_LIMIT = 25;

export function getBiggestBtcIOAddress(io: BtcApiTx['vin' | 'vout']) {
    return io.slice().sort((a, b) => toBigOrZero(b.value).cmp(toBigOrZero(a.value)))[0]
        ?.addresses?.[0];
}

function sumBtcIOValues(io: BtcApiTx['vin' | 'vout']) {
    return io.reduce((acc, v) => acc.plus(toBigOrZero(v.value)), toBig(0));
}

function btcTxNetAmount(tx: BtcApiTx) {
    const hasOnlyOwnInputs = tx.vin.length > 0 && tx.vin.every(v => v.isOwn);
    if (hasOnlyOwnInputs) {
        return { isInitiator: true, weiAmount: sumBtcIOValues(tx.vout.filter(v => !v.isOwn)) };
    }

    // foreign inputs (coinjoin, batched payouts) fund foreign outputs: only our balance change counts
    const delta = sumBtcIOValues(tx.vout.filter(v => v.isOwn)).minus(
        sumBtcIOValues(tx.vin.filter(v => v.isOwn))
    );
    if (delta.gte(0)) {
        return { isInitiator: false, weiAmount: delta };
    }

    const sentWithoutFee = delta.abs().minus(toBigOrZero(tx.fees));
    return { isInitiator: true, weiAmount: sentWithoutFee.gt(0) ? sentWithoutFee : toBig(0) };
}

export function btcTxToActivityItem(
    tx: BtcApiTx,
    rate: Rate<BtcAsset, FiatAsset> | null
): BtcActivityItem | null {
    const { isInitiator, weiAmount } = btcTxNetAmount(tx);

    const fromAddress = getBiggestBtcIOAddress(
        tx.vin.filter(v => Boolean(v.isOwn) === isInitiator)
    );

    const toAddress =
        getBiggestBtcIOAddress(tx.vout.filter(v => Boolean(v.isOwn) === !isInitiator)) ??
        getBiggestBtcIOAddress(tx.vout);

    if (!fromAddress || !toAddress) {
        return null;
    }

    let fee: TransactionFeeCrypto<BtcAsset> | undefined;
    try {
        if (tx.fees) {
            fee = {
                type: 'crypto',
                amount: BtcAssetAmount.fromWeiAmount(tx.fees)
            };
        }
    } catch {
        //
    }

    return {
        type: 'transaction',
        key: tx.txid,
        timestamp: (tx.blockTime || 0) * 1000,
        transaction: {
            isInitiator,
            fromAddress,
            toAddress,
            value: BtcAssetAmount.fromWeiAmount(weiAmount),
            fee,
            rate,
            raw: tx
        }
    };
}

function historicalRate(
    tx: BtcApiTxWithBtcRate,
    fiat: FiatAsset
): Rate<BtcAsset, FiatAsset> | null {
    return tx.btcRate === undefined ? null : new Rate(BTC_ASSET, fiat, toBig(tx.btcRate));
}

export async function fetchBtcActivity(
    btcApi: BtcApi,
    wallet: Pick<BtcWalletReadOnly, 'type' | 'xpub' | 'address'>,
    fiat: FiatAsset,
    page: number,
    filters: IBtcHistoryFilters
): Promise<BtcHistoryPage> {
    const addressData = await btcApi.getAddressInfo(wallet, {
        details: 'txs',
        page,
        pageSize: ON_PAGE_ELEMENTS_LIMIT,
        currency: fiat.id.symbol
    });

    if (!addressData?.transactions || addressData.transactions.length === 0) {
        return { items: [], nextPage: null };
    }

    const items: BtcActivityItem[] = addressData.transactions
        .map(tx => btcTxToActivityItem(tx, historicalRate(tx, fiat)))
        .filter((item): item is BtcActivityItem => item !== null)
        .filter(tx => {
            if (filters.isInitiator !== undefined) {
                return tx.transaction.isInitiator === filters.isInitiator;
            }
            return true;
        });

    const currentPage = addressData.page ?? 1;
    const totalPages = addressData.totalPages ?? 0;
    const hasNextPage = totalPages > 0 && currentPage < totalPages;

    return { items, nextPage: hasNextPage ? page + 1 : null };
}
