import type Big from 'big.js';

import type { BtcApiUtxo } from '../../api/btc';
import { BtcAssetAmount } from '../../entities/asset/exact-crypto-assets-amounts';
import { isInteger, toBig } from '../../utils';

// (36 outpoint + 1 script length + 4 sequence) * 4 + witness (1 + 1 + 73 + 1 + 33), in weight units
const P2WPKH_INPUT_WEIGHT = 273;

export function getUtxoTotal(utxos: { value: string }[]) {
    return BtcAssetAmount.fromWeiAmount(utxos.reduce((sum, u) => sum + BigInt(u.value), 0n));
}

export function utxoPathToStruct(utxo: BtcApiUtxo) {
    if (!utxo.path) {
        throw new Error(`UTXO ${utxo.txid}:${utxo.vout} has no derivation path`);
    }

    const [_, __, ___, ____, changeS, addressIndexS] = utxo.path.split('/');

    if (!isInteger(changeS) || !isInteger(addressIndexS)) {
        throw new Error(`Unexpected derivation path: ${utxo.path}`);
    }

    const change = parseInt(changeS);
    const addressIndex = parseInt(addressIndexS);

    if (change < 0 || addressIndex < 0) {
        throw new Error(`Unexpected derivation path: ${utxo.path}`);
    }

    return {
        change,
        addressIndex
    };
}

export function excludeDustUtxos<T extends { value: string }>(utxos: T[], feeSatVb: Big): T[] {
    const inputFeeSat = feeSatVb.mul(P2WPKH_INPUT_WEIGHT).div(4);
    return utxos.filter(u => toBig(u.value).gt(inputFeeSat));
}
