import { describe, expect, it } from 'vitest';

import { bootConfigSchema } from '../../../src/api/config/models';

const flameSchema = bootConfigSchema.shape.blockchains.shape.flame;

const TESTNET = {
    rpc_url: 'https://flame.test',
    explorer_account_url: 'https://flame.test/explorer/#/actor/%s',
    explorer_tx_url: 'https://flame.test/explorer/#/tx/%s'
};

const MINT = { api_url: 'https://mint.test', burn_notice_blocks: 6, burn_gap_blocks: 10 };

describe('bootConfigSchema flame', () => {
    it('drops a malformed network entry and keeps the valid one', () => {
        expect(
            flameSchema.parse({ mainnet: { rpc_url: 'http://flame.test' }, testnet: TESTNET })
        ).toEqual({ mainnet: undefined, testnet: TESTNET });
    });

    it('keeps a mint entry that names its burn timing', () => {
        expect(flameSchema.parse({ testnet: { ...TESTNET, mint: MINT } })?.testnet?.mint).toEqual(
            MINT
        );
    });

    it.each([
        ['an insecure url', { ...MINT, api_url: 'http://mint.test' }],
        ['no burn gap', { ...MINT, burn_gap_blocks: undefined }],
        ['a negative burn gap', { ...MINT, burn_gap_blocks: -1 }],
        ['a fractional burn gap', { ...MINT, burn_gap_blocks: 1.5 }],
        ['a gap the mint service refuses', { ...MINT, burn_gap_blocks: 21 }],
        ['no burn notice', { ...MINT, burn_notice_blocks: undefined }],
        ['a negative burn notice', { ...MINT, burn_notice_blocks: -1 }]
    ])('drops a mint entry with %s and keeps the network', (_, mint) => {
        expect(flameSchema.parse({ testnet: { ...TESTNET, mint } })).toEqual({
            mainnet: undefined,
            testnet: { ...TESTNET, mint: undefined }
        });
    });
});
