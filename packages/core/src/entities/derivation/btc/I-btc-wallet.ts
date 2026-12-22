import type { BtcWalletId } from './btc-wallet-id';
import type { BtcNetwork, BtcWalletType } from '../../blockchain';
import type { BtcSigningRequest, IBtcSigningResource } from '../../signer';
import type { Derivation } from '../derivation';

export interface BtcWalletReadOnly {
    type: BtcWalletType.NATIVE_SEGWIT;
    id: BtcWalletId;
    address: string;
    network: BtcNetwork;
    xpub: string | null;
}

export interface SignableBtcWallet extends BtcWalletReadOnly {
    derivationRef: Derivation;

    xpub: string;

    isPrevTxsRequired: boolean;

    sign(tx: BtcSigningRequest): Promise<Buffer>;

    unlockSigning(): Promise<IBtcSigningResource>;
}

export type BtcWallet = BtcWalletReadOnly | SignableBtcWallet;
