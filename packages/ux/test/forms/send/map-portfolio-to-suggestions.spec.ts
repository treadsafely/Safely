import { describe, expect, it } from 'vitest';

import type { IDerivation, Portfolio } from '@safely/core';
import { BLOCKCHAIN_NAME, PortfolioType } from '@safely/core';

import { mapPortfolioToSuggestions } from '../../../src/features/forms/send/utils';

const id = (value: string) => ({
    toString: () => value,
    isEq: (o: { toString(): string }) => o.toString() === value
});

const derivation = (index: number) =>
    ({
        id: id(`d${index}`),
        index,
        chains: { btc: { wallets: [{ address: `bc1-${index}` }] } }
    }) as unknown as IDerivation;

const bip39 = {
    type: PortfolioType.BIP39,
    id: id('p'),
    meta: { name: 'Main', icon: { type: 'emoji', value: '🙂' } },
    getDerivations: () => [derivation(0)],
    flame: null
} as unknown as Portfolio;

const watchOnly = {
    type: PortfolioType.WATCH_ONLY,
    id: id('w'),
    meta: { name: 'Watch', icon: { type: 'emoji', value: '👀' } },
    wallet: { address: 'bc1-watch' }
} as unknown as Portfolio;

const testnet = {
    type: PortfolioType.BIP39,
    id: id('test'),
    meta: { name: 'Testnet', icon: { type: 'emoji', value: '🔥' } },
    getDerivations: () => [derivation(1)],
    flame: { wallets: [{ receivingAddress: 't1-test' }] }
} as unknown as Portfolio;

const name = (n: number) => `Wallet ${n}`;

describe('mapPortfolioToSuggestions', () => {
    it('suggests BTC addresses by default, a testnet wallet included', () => {
        expect(mapPortfolioToSuggestions(bip39, undefined, name).map(s => s.address)).toEqual([
            'bc1-0'
        ]);
        expect(mapPortfolioToSuggestions(testnet, undefined, name).map(s => s.address)).toEqual([
            'bc1-1'
        ]);
    });

    it('suggests only wallets with a Flame account for Flame', () => {
        expect(mapPortfolioToSuggestions(testnet, undefined, name, BLOCKCHAIN_NAME.FLAME)).toEqual([
            { id: 'test', address: 't1-test', meta: testnet.meta }
        ]);
        expect(mapPortfolioToSuggestions(bip39, undefined, name, BLOCKCHAIN_NAME.FLAME)).toEqual(
            []
        );
        expect(
            mapPortfolioToSuggestions(watchOnly, undefined, name, BLOCKCHAIN_NAME.FLAME)
        ).toEqual([]);
    });

    it('does not suggest the active Flame wallet to itself', () => {
        expect(
            mapPortfolioToSuggestions(
                testnet,
                { portfolioId: testnet.id },
                name,
                BLOCKCHAIN_NAME.FLAME
            )
        ).toEqual([]);
    });
});
