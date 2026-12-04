import { useMutation } from '@tanstack/react-query';
import { v7 as uuid7 } from 'uuid';

import type {
    FlameMintCommitmentSpec,
    MintPlan,
    MintScheduleCommitment,
    SignedMintScheduleCommitment
} from '@safely/core';
import {
    FlameMintApiError,
    mintNodeFromApi,
    signedMintScheduleCommitmentToApi,
    toBig
} from '@safely/core';

import { useSendChains } from '../blockchain-send';
import { MintRejectedError, MintUnavailableError } from './errors';
import { useMintFlowContext } from './useMintFlowContext';

export type SubmitMintInput = {
    plan: MintPlan;
    replaces: MintScheduleCommitment | null;
};

// TODO: read the next lock height from the locally persisted commitment once it lands in sync storage
function resolveStartHeight(replaces: MintScheduleCommitment | null, tipHeight: number): number {
    if (!replaces) {
        return tipHeight;
    }
    if (replaces.nextLockHeight === null) {
        throw new MintUnavailableError(`commitment ${replaces.id} has no scheduled burn left`);
    }
    return replaces.nextLockHeight;
}

export function useSubmitMint() {
    const resolveContext = useMintFlowContext();
    const btcChain = useSendChains().btc;

    return useMutation<SignedMintScheduleCommitment, Error, SubmitMintInput>({
        async mutationFn({ plan, replaces }) {
            if (!btcChain?.utxos || btcChain.isLocked) {
                throw new MintUnavailableError('wallet balance is not ready to fund the mint');
            }
            const context = resolveContext();
            const { api, btcApi, builder } = context;

            const [nodes, tipHeight, fees, reserveUtxos] = await Promise.all([
                api.getNodes(),
                btcApi.getBlockTipHeight(),
                btcApi.getFeePrice(),
                context.getReserveUtxos()
            ]);
            const node = nodes.nodes.map(mintNodeFromApi).find(item => item.id === plan.nodeId);
            if (!node) {
                throw new MintUnavailableError(`node ${plan.nodeId} does not take delegations`);
            }
            const feeRateSatVb = toBig(fees.fast_send.fee);
            const spec: FlameMintCommitmentSpec = {
                plan,
                node,
                startHeight: resolveStartHeight(replaces, tipHeight),
                feeRateSatVb
            };

            const consolidation = replaces
                ? await builder.signReserveConsolidation(btcChain.utxos, reserveUtxos, feeRateSatVb)
                : null;
            const txs = consolidation
                ? await builder.sign(spec, [], [consolidation.reserveUtxo])
                : await builder.sign(spec, btcChain.utxos, reserveUtxos);
            const commitment: SignedMintScheduleCommitment = {
                id: uuid7(),
                plan,
                reserveAddress: builder.reserveAddress,
                replaces: replaces?.id ?? null,
                txs
            };

            // broadcast only once the new chain is signed: this tx is what invalidates the old one
            if (consolidation) {
                await btcApi.sendTransaction(consolidation.rawTx);
            }

            // TODO: persist the signed commitment in sync storage before submitting, so any device can cancel a refused one
            try {
                await api.submitCommitment(
                    commitment.id,
                    signedMintScheduleCommitmentToApi(commitment)
                );
            } catch (error) {
                if (error instanceof FlameMintApiError && error.isRejection) {
                    throw new MintRejectedError(error.code, error.message);
                }
                throw error;
            }

            if (!consolidation) {
                await btcApi.sendTransaction(txs[0].rawTx);
            }
            await context.invalidate();
            return commitment;
        }
    });
}
