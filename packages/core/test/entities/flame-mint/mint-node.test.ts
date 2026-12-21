import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BtcNetwork } from '../../../src/entities/blockchain';
import {
    isMintNodeAvailableFor,
    mintNodeFromStorage,
    mintNodeLinkParams,
    mintNodeToStorage,
    parseMintNodeLinkParams
} from '../../../src/entities/flame-mint';

// BIP-173 test vector
const btcAddress = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';
const flameWallet = 'flame-wallet';

const input = { name: 'Node', btcAddress, flameWallet };

describe('mint node', () => {
    it('is stored under its address', () => {
        const key = mintNodeToStorage(input, 1).__setId;

        expect(mintNodeToStorage({ ...input, name: 'Renamed', flameWallet: 'x' }, 2).__setId).toBe(
            key
        );
        expect(mintNodeToStorage({ ...input, btcAddress: 'other' }, 1).__setId).not.toBe(key);
    });

    it('restores a stored node with its network taken from the node address', () => {
        const node = mintNodeFromStorage(mintNodeToStorage(input, 7));

        expect(node).toEqual({
            name: 'Node',
            btcAddress,
            flameWallets: [flameWallet],
            network: BtcNetwork.TESTNET,
            createdAt: 7,
            isArchived: false
        });
    });

    it('skips a stored node whose address is invalid or not normalized', () => {
        expect(mintNodeFromStorage(mintNodeToStorage({ ...input, btcAddress: 'x' }, 1))).toBeNull();
        expect(
            mintNodeFromStorage(
                mintNodeToStorage({ ...input, btcAddress: btcAddress.toUpperCase() }, 1)
            )
        ).toBeNull();
    });

    it('is available only to a listed Flame wallet, and to none once archived', () => {
        const node = mintNodeFromStorage(mintNodeToStorage(input, 1))!;

        expect(isMintNodeAvailableFor(node, flameWallet)).toBe(true);
        expect(isMintNodeAvailableFor(node, 'other')).toBe(false);
        expect(isMintNodeAvailableFor({ ...node, isArchived: true }, flameWallet)).toBe(false);
    });
});

describe('mint node link', () => {
    const flameAddress = 'flame-address';

    beforeEach(() => {
        vi.spyOn(globalThis.flameSdk, 'validateReceivingAddress').mockImplementation(
            address => address === flameAddress
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('round-trips its own params, trimming the name', () => {
        const params = mintNodeLinkParams({ ...input, flameWallet: flameAddress });

        expect(parseMintNodeLinkParams(params)).toEqual({ ...input, flameWallet: flameAddress });
        expect(parseMintNodeLinkParams({ ...params, name: '  Node  ' })?.name).toBe('Node');
    });

    it('reads an upper case address as the same node', () => {
        const params = mintNodeLinkParams({ ...input, flameWallet: flameAddress });

        expect(
            parseMintNodeLinkParams({ ...params, node_btc_address: btcAddress.toUpperCase() })
                ?.btcAddress
        ).toBe(btcAddress);
    });

    it('rejects anything outside the strict shape', () => {
        const params = mintNodeLinkParams({ ...input, flameWallet: flameAddress });

        expect(parseMintNodeLinkParams({ ...params, extra: '1' })).toBeNull();
        expect(parseMintNodeLinkParams({ ...params, name: '   ' })).toBeNull();
        expect(parseMintNodeLinkParams({ ...params, name: 'n'.repeat(41) })).toBeNull();
        expect(parseMintNodeLinkParams({ ...params, node_btc_address: 'x' })).toBeNull();
        expect(parseMintNodeLinkParams({ ...params, allowed_flame_wallet: 'x' })).toBeNull();
        expect(parseMintNodeLinkParams({ name: 'Node' })).toBeNull();
        expect(parseMintNodeLinkParams(undefined)).toBeNull();
    });
});
