import { useMutation } from '@tanstack/react-query';

import { toBig } from '@safely/core';

import { useMintFlowContext } from './useMintFlowContext';

export type StopMintInput = {
    commitmentId: string;
    refundReserve: boolean;
};

export type StopMintResult = {
    refundTxid: string | null;
};

export function useStopMint() {
    const resolveContext = useMintFlowContext();

    return useMutation<StopMintResult, Error, StopMintInput>({
        async mutationFn({ commitmentId, refundReserve }) {
            const context = resolveContext();
            const { api, btcApi, builder } = context;

            await api.stopCommitment(commitmentId);

            let refundTxid: string | null = null;
            if (refundReserve) {
                const [utxos, fees] = await Promise.all([
                    context.getReserveUtxos(),
                    btcApi.getFeePrice()
                ]);
                const refund = await builder.signRefund(utxos, toBig(fees.normal_send.fee));
                refundTxid = (await btcApi.sendTransaction(refund.rawTx)).txid;
            }

            await context.invalidate();
            return { refundTxid };
        }
    });
}
