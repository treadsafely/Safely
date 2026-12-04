import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MintApiScheduleCommitmentRequest, RequestSigner } from '../../../src';
import { FLAME_MINT_API_ERROR_CODE, FlameMintApi, FlameMintApiError } from '../../../src';

const BASE_URL = 'http://mint.test/';

const commitment = {
    id: 'commitment-1',
    status: 'active',
    plan: { node_id: 'node-1', flame_address: 'flame-1', burn_per_period_sats: '10000' },
    started_at: 1,
    ended_at: null,
    end_reason: null,
    next_lock_height: 900_144,
    totals: {
        burns_count: 1,
        burned_sats: '9800',
        node_fee_sats: '200',
        minted_flm: '5000000000'
    }
};

const submit: MintApiScheduleCommitmentRequest = {
    plan: commitment.plan,
    reserve_address: 'bc1reserve',
    replaces: null,
    txs: [{ txid: 'bb'.repeat(32), raw_tx: '01', lock_height: 900_000 }]
};

const respond = (body: unknown, status = 200) =>
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

const sign = vi.fn<RequestSigner['sign']>(() => Promise.resolve('Safely-RO sig'));
const signer: RequestSigner = { sign };

async function rejectionOf(promise: Promise<unknown>): Promise<FlameMintApiError> {
    const error: unknown = await promise.then(
        () => undefined,
        (e: unknown) => e
    );
    if (!(error instanceof FlameMintApiError)) {
        throw new Error('expected a FlameMintApiError');
    }
    return error;
}

describe('FlameMintApi', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reads public data without signing', async () => {
        const fetchMock = respond({
            nodes: [
                {
                    id: 'node-1',
                    name: 'Node',
                    emoji: '🔥',
                    accent: 'unknown-accent',
                    active_since: 1,
                    commission_bps: 200,
                    fee_address: 'bc1node',
                    delegation_key: 'ab'.repeat(32),
                    minted_flm: '100',
                    delegators_count: 3
                }
            ]
        });
        vi.stubGlobal('fetch', fetchMock);

        const { nodes } = await new FlameMintApi({ baseUrl: BASE_URL, signer }).getNodes();

        expect(nodes[0]).toMatchObject({ accent: 'orange' });
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe('http://mint.test/v1/mint/nodes');
        expect(init!.headers).not.toHaveProperty('Authorization');
    });

    it('submits a commitment with an idempotent signed PUT', async () => {
        const fetchMock = respond(commitment);
        vi.stubGlobal('fetch', fetchMock);

        await expect(
            new FlameMintApi({ baseUrl: BASE_URL, signer }).submitCommitment('commitment-1', submit)
        ).resolves.toEqual(commitment);

        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe('http://mint.test/v1/mint/commitments/commitment-1');
        expect(init!.method).toBe('PUT');
        expect(init!.headers).toMatchObject({ Authorization: 'Safely-RO sig' });
        expect(JSON.parse(init!.body as string)).toEqual(submit);
        expect(sign).toHaveBeenCalledWith(
            'PUT',
            '/v1/mint/commitments/commitment-1',
            JSON.stringify(submit)
        );
    });

    it('stops a commitment with a signed DELETE', async () => {
        const fetchMock = respond({ commitment: null });
        vi.stubGlobal('fetch', fetchMock);

        await new FlameMintApi({ baseUrl: BASE_URL, signer }).stopCommitment('commitment-1');

        const [, init] = fetchMock.mock.calls[0]!;
        expect(init!.method).toBe('DELETE');
        expect(init!.headers).toMatchObject({ Authorization: 'Safely-RO sig' });
    });

    it('tells a rejection from an outcome it cannot know', async () => {
        vi.stubGlobal('fetch', respond({ error: 'bad chain', code: 'chain_invalid' }, 422));
        const api = new FlameMintApi({ baseUrl: BASE_URL, signer });

        const rejection = await rejectionOf(api.submitCommitment('commitment-1', submit));
        expect(rejection.code).toBe(FLAME_MINT_API_ERROR_CODE.CHAIN_INVALID);
        expect(rejection.isRejection).toBe(true);

        vi.stubGlobal('fetch', respond({ error: 'unavailable' }, 503));
        const unknown = await rejectionOf(api.submitCommitment('commitment-1', submit));
        expect(unknown.isRejection).toBe(false);
        expect(unknown.code).toBeNull();
    });
});
