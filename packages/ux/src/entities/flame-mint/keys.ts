import { defineQueryKeys, finalKey } from '../../shared';

export const flameMintKeys = defineQueryKeys('flame-mint', {
    currentPrice: (_apiId: string) => finalKey,
    feeRates: (_apiId: string) => finalKey,
    priceChart: (_apiId: string, _startDate: number, _endDate: number) => finalKey,
    commitments: (_apiId: string, _walletId: string) => finalKey,
    burns: (_apiId: string, _walletId: string, _commitmentId: string | null) => finalKey,
    reserveUtxos: (_walletId: string, _reserveAddress: string) => finalKey
});
