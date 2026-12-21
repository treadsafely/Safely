import { describe, expect, it, vi } from 'vitest';

import type { MintApiScheduleCommitmentRequest } from '@safely/core';
import { BtcApiError, FlameMintApiError } from '@safely/core';
import type { Logger } from '@safely/sync';

import { MintRejectedError, MintUnconfirmedError } from '../../src/features/mint-flow/errors';
import {
    MintCommitmentRegistrar,
    sendMintCancellation
} from '../../src/features/mint-flow/mint-commitment-registrar';

const request: MintApiScheduleCommitmentRequest = {
    plan: {
        node_btc_address: 'node',
        flame_address: 'flame',
        burn_per_period_sats: '5000',
        burn_duration_blocks: 144
    },
    reserve_address: 'reserve',
    replaces: 'old',
    txs: [{ txid: 'a'.repeat(64), raw_tx: 'ab', lock_height: 1000 }]
};

const logger = { warn: vi.fn() } as unknown as Logger;

function setup() {
    const api = {
        submitCommitment: vi.fn().mockResolvedValue({}),
        stopCommitment: vi.fn().mockResolvedValue({})
    };
    return { api, registrar: new MintCommitmentRegistrar(api, logger, 0) };
}

describe('MintCommitmentRegistrar', () => {
    it('sends the same commitment again when the first answer is lost', async () => {
        const { api, registrar } = setup();
        api.submitCommitment.mockRejectedValueOnce(new FlameMintApiError('down', 503));

        await registrar.submit('new', request);

        expect(api.submitCommitment.mock.calls).toEqual([
            ['new', request],
            ['new', request]
        ]);
    });

    it('does not repeat a refused commitment', async () => {
        const { api, registrar } = setup();
        api.submitCommitment.mockRejectedValue(new FlameMintApiError('bad', 422));

        await expect(registrar.submit('new', request)).rejects.toBeInstanceOf(MintRejectedError);
        expect(api.submitCommitment).toHaveBeenCalledTimes(1);
    });

    it('does not take an outage or a failed request signature for a refusal', async () => {
        const { api, registrar } = setup();
        for (const status of [503, 401]) {
            api.submitCommitment.mockRejectedValue(new FlameMintApiError('failed', status));
            await expect(registrar.submit('new', request)).rejects.toBeInstanceOf(
                MintUnconfirmedError
            );
        }
    });

    it('takes an accepted commitment with an unreadable answer for accepted', async () => {
        const { api, registrar } = setup();
        api.submitCommitment.mockRejectedValue(new FlameMintApiError('bad answer', 200));

        await expect(registrar.submit('new', request)).resolves.toBeUndefined();
        expect(api.submitCommitment).toHaveBeenCalledTimes(1);
    });

    it('takes an unknown commitment for stopped and reports an outage', async () => {
        const { api, registrar } = setup();
        api.stopCommitment.mockRejectedValue(new FlameMintApiError('gone', 404));
        expect(await registrar.stop('old')).toBe(true);

        api.stopCommitment.mockRejectedValue(new FlameMintApiError('down', 503));
        expect(await registrar.stop('old')).toBe(false);
    });
});

describe('sendMintCancellation', () => {
    const tx = { txid: 'a'.repeat(64), rawTx: 'ab' };
    const failure = new BtcApiError('timeout', 408);

    it('passes when the answer was lost but the network has the tx', async () => {
        const btcApi = {
            sendTransaction: vi.fn().mockRejectedValue(failure),
            getTransaction: vi.fn().mockResolvedValue({})
        };
        await expect(sendMintCancellation(btcApi, tx)).resolves.toBeUndefined();
    });

    it('fails with the send error when the network does not have it', async () => {
        const btcApi = {
            sendTransaction: vi.fn().mockRejectedValue(failure),
            getTransaction: vi.fn().mockRejectedValue(new BtcApiError('not found', 404))
        };
        await expect(sendMintCancellation(btcApi, tx)).rejects.toBe(failure);
    });
});
