import { describe, expect, it } from 'vitest';

import { BtcNetwork } from '../../../src/entities/blockchain';
import {
    mintNodeFromStorage,
    mintNodeId,
    mintNodeToStorage,
    normalizeMintNodeDelegationKey
} from '../../../src/entities/flame-mint';

// BIP-173 test vector
const feeAddress = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';

const input = { name: 'Node', delegationKey: 'ab'.repeat(33), feeAddress, commissionBps: 250 };

describe('mint node', () => {
    it('normalizes a delegation key and rejects what is not hex bytes', () => {
        expect(normalizeMintNodeDelegationKey(' 0xABcd ')).toBe('abcd');
        expect(normalizeMintNodeDelegationKey('abc')).toBeNull();
        expect(normalizeMintNodeDelegationKey('zz')).toBeNull();
        expect(normalizeMintNodeDelegationKey('')).toBeNull();
    });

    it('derives the id from the minting parameters but not from the name', () => {
        const id = mintNodeId(input);
        const renamed = { ...input, name: 'Renamed' };

        expect(id).toMatch(/^[0-9a-f]{64}$/);
        expect(mintNodeId(renamed)).toBe(id);
        expect(mintNodeId({ ...input, commissionBps: 251 })).not.toBe(id);
        expect(mintNodeId({ ...input, delegationKey: 'cd'.repeat(33) })).not.toBe(id);
    });

    it('restores a stored node as active, with its network taken from the fee address', () => {
        const node = mintNodeFromStorage(mintNodeToStorage(input, 7));

        expect(Array.from(node!.delegationKey)).toEqual(Array(33).fill(0xab));
        expect(node).toMatchObject({
            id: mintNodeId(input),
            name: 'Node',
            feeAddress,
            commissionBps: 250,
            network: BtcNetwork.TESTNET,
            createdAt: 7,
            isActive: true
        });
    });

    it('skips a stored node it cannot mint with or whose id does not match its parameters', () => {
        expect(mintNodeFromStorage(mintNodeToStorage({ ...input, feeAddress: 'x' }, 1))).toBeNull();
        expect(
            mintNodeFromStorage(mintNodeToStorage({ ...input, commissionBps: 10_001 }, 1))
        ).toBeNull();
        expect(
            mintNodeFromStorage({ ...mintNodeToStorage(input, 1), commissionBps: 0 })
        ).toBeNull();
    });
});
