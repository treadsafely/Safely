import { Address, NETWORK, OutScript } from '@scure/btc-signer';
import type { BTC_NETWORK } from '@scure/btc-signer/utils.js';

import { BtcAssetAmount } from '../../entities/asset';
import { BtcNetwork, btcNetworkConfig } from '../../entities/blockchain/btc';

export type BitcoinAddressType = 'P2PKH' | 'P2SH' | 'P2WPKH' | 'P2WSH' | 'P2TR';

// Bitcoin Core GetDustThreshold (policy/policy.cpp) at the default dustRelayFee of 3000 sat/kvB.
const DUST_SAT: Record<BitcoinAddressType, bigint> = {
    P2PKH: 546n,
    P2SH: 540n,
    P2WPKH: 294n,
    P2WSH: 330n,
    P2TR: 330n
};

const SCURE_TYPES: Partial<Record<string, BitcoinAddressType>> = {
    pkh: 'P2PKH',
    sh: 'P2SH',
    wpkh: 'P2WPKH',
    wsh: 'P2WSH',
    tr: 'P2TR'
};

export class BtcAddress {
    public static validForNetwork(address: string): BtcNetwork | null {
        const isValidForMainnet = this.validate(address, btcNetworkConfig[BtcNetwork.MAINNET]);
        if (isValidForMainnet) {
            return BtcNetwork.MAINNET;
        }

        const isValidForTestnet = this.validate(address, btcNetworkConfig[BtcNetwork.TESTNET]);
        if (isValidForTestnet) {
            return BtcNetwork.TESTNET;
        }

        return null;
    }

    public static validate(address: string, network: BTC_NETWORK = NETWORK): boolean {
        try {
            return !!Address(network).decode(address);
        } catch {
            return false;
        }
    }

    // BIP-173 lets a bech32 address come in upper case, as QR codes often do.
    public static normalize(address: string): string | null {
        const network = this.validForNetwork(address);
        if (!network) {
            return null;
        }
        const lowerCased = address.toLowerCase();
        return lowerCased.startsWith(`${btcNetworkConfig[network].bech32}1`) ? lowerCased : address;
    }

    public static type(address: string): BitcoinAddressType {
        const network = this.validForNetwork(address);
        const decoded = network && Address(btcNetworkConfig[network]).decode(address);
        const type = decoded && SCURE_TYPES[decoded.type];
        if (!type) {
            throw new Error(`Unknown address type: ${address}`);
        }
        return type;
    }

    public static scriptType(script: Uint8Array): BitcoinAddressType | undefined {
        try {
            return SCURE_TYPES[OutScript.decode(script).type];
        } catch {
            return undefined;
        }
    }

    public static dustLimit(address: string): BtcAssetAmount {
        return this.typeDustLimit(this.type(address));
    }

    public static typeDustLimit(type: BitcoinAddressType): BtcAssetAmount {
        return BtcAssetAmount.fromWeiAmount(DUST_SAT[type]);
    }

    public static isSegWit(address: string): boolean {
        const type = this.type(address);
        return type === 'P2WPKH' || type === 'P2WSH' || type === 'P2TR';
    }

    public static isLegacy(address: string): boolean {
        const type = this.type(address);
        return type === 'P2PKH' || type === 'P2SH';
    }
}
