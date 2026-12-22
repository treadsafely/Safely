import { useMutation } from '@tanstack/react-query';

import type { FlameMintCommitmentBuilder, MintSignedTx } from '@safely/core';
import { FlameMintNothingToRefundError, toBig } from '@safely/core';

import { MintUnconfirmedError } from './errors';
import { sendMintCancellation } from './mint-commitment-registrar';
import { MINT_MUTATION_SCOPE } from './mutation-scope';
import type { MintFlowContext } from './useMintFlowContext';
import { useMintFlowContext } from './useMintFlowContext';

export type StopMintInput = {
    commitmentId: string;
};

export type StopMintResult = {
    refundTxid: string | null;
    isConfirmed: boolean;
};

async function signRefund(
    context: MintFlowContext,
    builder: FlameMintCommitmentBuilder
): Promise<MintSignedTx | null> {
    const [utxos, fees] = await Promise.all([
        context.getReserveUtxos(),
        context.btcApi.getFeePrice()
    ]);
    try {
        using signer = await builder.unlockSigning();
        return await builder.signRefund(signer, utxos, toBig(fees.normal_send.fee));
    } catch (error) {
        if (error instanceof FlameMintNothingToRefundError) {
            return null;
        }
        throw error;
    }
}

export function useStopMint() {
    const resolveContext = useMintFlowContext();

    return useMutation<StopMintResult, Error, StopMintInput>({
        scope: MINT_MUTATION_SCOPE,
        async mutationFn({ commitmentId }) {
            const context = resolveContext();
            const { btcApi, builder, registrar } = context;

            const refund = await signRefund(context, builder);
            if (refund) {
                await sendMintCancellation(btcApi, refund);
            }
            const isConfirmed = await registrar.stop(commitmentId);
            await context.invalidate();
            // without a refund only the server can stop the chain
            if (!refund && !isConfirmed) {
                throw new MintUnconfirmedError(`the stop of ${commitmentId} was not confirmed`);
            }
            return { refundTxid: refund?.txid ?? null, isConfirmed };
        }
    });
}
