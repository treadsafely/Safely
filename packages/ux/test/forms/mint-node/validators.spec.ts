import { describe, expect, it } from 'vitest';

import type { MintNode } from '@safely/core';
import { BtcNetwork, mintNodeId } from '@safely/core';

import { MintNodeFormError, validateMintNodeForm } from '../../../src/features/forms/mint-node';

// BIP-173 test vectors
const MAINNET_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const TESTNET_ADDRESS = 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx';

const values = {
    name: ' My node ',
    delegationKey: '0xAB' + 'ab'.repeat(31),
    feeAddress: MAINNET_ADDRESS,
    commissionPercent: '2,5'
};

describe('validateMintNodeForm', () => {
    it('parses a complete form into the node input', () => {
        expect(validateMintNodeForm(values, BtcNetwork.MAINNET, [])).toEqual({
            errors: {},
            result: {
                name: 'My node',
                delegationKey: 'ab'.repeat(32),
                feeAddress: MAINNET_ADDRESS,
                commissionBps: 250
            }
        });
    });

    it('gives no result and no error while a field is empty', () => {
        expect(validateMintNodeForm({ ...values, name: '' }, BtcNetwork.MAINNET, [])).toEqual({
            errors: {},
            result: null
        });
    });

    it('reports each invalid field', () => {
        const { errors, result } = validateMintNodeForm(
            { ...values, delegationKey: 'xyz', feeAddress: 'nope', commissionPercent: '100.5' },
            BtcNetwork.MAINNET,
            []
        );

        expect(result).toBeNull();
        expect(errors).toEqual({
            delegationKey: MintNodeFormError.INVALID_DELEGATION_KEY,
            feeAddress: MintNodeFormError.INVALID_FEE_ADDRESS,
            commissionPercent: MintNodeFormError.INVALID_COMMISSION
        });
    });

    it('rejects a fee address of the other network', () => {
        const { errors } = validateMintNodeForm(
            { ...values, feeAddress: TESTNET_ADDRESS },
            BtcNetwork.MAINNET,
            []
        );

        expect(errors).toEqual({ feeAddress: MintNodeFormError.WRONG_NETWORK });
    });

    it('rejects a node already in the list, but not one that was removed', () => {
        const { result } = validateMintNodeForm(values, BtcNetwork.MAINNET, []);
        const node = { id: mintNodeId(result!), isActive: true } as MintNode;

        expect(validateMintNodeForm(values, BtcNetwork.MAINNET, [node])).toEqual({
            errors: { delegationKey: MintNodeFormError.ALREADY_ADDED },
            result: null
        });
        expect(
            validateMintNodeForm(values, BtcNetwork.MAINNET, [{ ...node, isActive: false }]).result
        ).toEqual(result);
    });
});
