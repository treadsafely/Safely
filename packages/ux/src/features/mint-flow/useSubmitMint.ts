import { useMutation } from '@tanstack/react-query';
import type Big from 'big.js';
import { v7 as uuid7 } from 'uuid';

import type {
    BtcApiUtxo,
    FlameMintCommitmentBuilder,
    FlameMintCommitmentSpec,
    MintCommitmentTx,
    MintNode,
    MintPlan,
    MintReserveConsolidation,
    MintScheduleCommitment,
    SignedMintScheduleCommitment
} from '@safely/core';
import {
    mintFeeRatesFromApi,
    mintScheduleCommitmentFromApi,
    signedMintScheduleCommitmentToApi,
    toBig
} from '@safely/core';

import { useSendChains } from '../blockchain-send';
import { MintUnavailableError } from './errors';
import { sendMintCancellation } from './mint-commitment-registrar';
import { MINT_MUTATION_SCOPE } from './mutation-scope';
import { useMintFlowContext } from './useMintFlowContext';
import { resolveActiveMintCommitment } from '../../entities';

export type SubmitMintInput = {
    plan: MintPlan;
    node: MintNode;
};

function resolveStartHeight(replaces: MintScheduleCommitment | null, tipHeight: number): number {
    if (!replaces) {
        return tipHeight;
    }
    if (replaces.nextLockHeight === null) {
        throw new MintUnavailableError(`commitment ${replaces.id} has no next lock height`);
    }
    // a burn that is already due would use up its late confirmation slack
    return Math.max(replaces.nextLockHeight, tipHeight);
}

async function signChain(
    builder: FlameMintCommitmentBuilder,
    params: {
        spec: FlameMintCommitmentSpec;
        walletUtxos: BtcApiUtxo[];
        reserveUtxos: BtcApiUtxo[];
        replaces: MintScheduleCommitment | null;
        transferFeeRate: Big;
    }
): Promise<{ consolidation: MintReserveConsolidation | null; txs: MintCommitmentTx[] }> {
    const { spec, walletUtxos, reserveUtxos, replaces, transferFeeRate } = params;
    using signer = await builder.unlockSigning();

    if (!replaces) {
        return {
            consolidation: null,
            txs: await builder.sign(signer, spec, walletUtxos, reserveUtxos)
        };
    }
    const consolidation = await builder.signReserveConsolidation(
        signer,
        walletUtxos,
        reserveUtxos,
        transferFeeRate
    );
    return {
        consolidation,
        txs: await builder.sign(signer, spec, [], [consolidation.reserveUtxo])
    };
}

export function useSubmitMint() {
    const resolveContext = useMintFlowContext();
    const btcChain = useSendChains().btc;

    return useMutation<SignedMintScheduleCommitment, Error, SubmitMintInput>({
        scope: MINT_MUTATION_SCOPE,
        async mutationFn({ plan, node }) {
            if (!btcChain?.utxos || btcChain.isLocked) {
                throw new MintUnavailableError('wallet balance is not ready to fund the mint');
            }
            const context = resolveContext();
            const { api, btcApi, builder, registrar } = context;

            const [tipHeight, fees, feeRates, reserveUtxos, { commitments }] = await Promise.all([
                btcApi.getBlockTipHeight(),
                btcApi.getFeePrice(),
                api.getFeeRates(),
                context.getReserveUtxos(),
                api.getCommitments()
            ]);
            const replaces = resolveActiveMintCommitment(
                commitments.map(mintScheduleCommitmentFromApi)
            );
            const spec: FlameMintCommitmentSpec = {
                plan,
                node,
                startHeight: resolveStartHeight(replaces, tipHeight),
                feeRates: mintFeeRatesFromApi(feeRates)
            };

            const { consolidation, txs } = await signChain(builder, {
                spec,
                walletUtxos: btcChain.utxos,
                reserveUtxos,
                replaces,
                transferFeeRate: toBig(fees.fast_send.fee)
            });
            const commitment: SignedMintScheduleCommitment = {
                id: uuid7(),
                plan,
                reserveAddress: builder.reserveAddress,
                replaces: replaces?.id ?? null,
                txs
            };

            const request = signedMintScheduleCommitmentToApi(commitment);

            try {
                if (consolidation && replaces) {
                    await sendMintCancellation(btcApi, consolidation);
                    try {
                        await registrar.submit(commitment.id, request);
                    } catch (error) {
                        // the transfer has already killed the old chain
                        await registrar.stop(replaces.id);
                        throw error;
                    }
                } else {
                    await registrar.submit(commitment.id, request);
                }
            } finally {
                await context.invalidate();
            }
            return commitment;
        }
    });
}
