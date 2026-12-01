import type { BtcAsset, CryptoAssetAmount } from '../../entities';

export class BtcSendDustError extends Error {}

export class BtcInsufficientFundsForFeeError extends Error {}

export class BtcTxChainInvalidStepError extends Error {}

export class BtcTxChainInsufficientFundsError extends Error {
    constructor(
        public readonly required: CryptoAssetAmount<BtcAsset>,
        public readonly available: CryptoAssetAmount<BtcAsset>
    ) {
        super(
            `Tx chain funding ${available.weiAmount} sat is below the required ${required.weiAmount} sat`
        );
    }
}
