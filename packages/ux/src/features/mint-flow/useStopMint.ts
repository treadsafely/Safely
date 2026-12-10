import { useMutation } from '@tanstack/react-query';

import type { FlameMintCommitmentBuilder, MintSignedTx } from '@safely/core';
import { FlameMintNothingToRefundError, toBig } from '@safely/core';

import type { MintFlowContext } from './useMintFlowContext';
import { useMintFlowContext } from './useMintFlowContext';

export type StopMintInput = {
    commitmentId: string;
    refundReserve: boolean;
};

export type StopMintResult = {
    refundTxid: string | null;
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
        return await builder.signRefund(utxos, toBig(fees.normal_send.fee));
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
        async mutationFn({ commitmentId, refundReserve }) {
            const context = resolveContext();
            const { api, btcApi, builder } = context;

            await api.stopCommitment(commitmentId);

            const refund = refundReserve ? await signRefund(context, builder) : null;
            const refundTxid = refund ? (await btcApi.sendTransaction(refund.rawTx)).txid : null;

            await context.invalidate();
            return { refundTxid };
        }
    });
}
