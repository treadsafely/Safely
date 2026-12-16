import { describe, expect, it } from 'vitest';

import {
    derivationKeyTemplate,
    policyOfDerivationKey
} from '../../../../../src/main/store/windows/tpm/derivation-key';

const POLICY = Buffer.alloc(32, 9);
const ATTRIBUTES_OFFSET = 4;
const USER_WITH_AUTH = 0x40;
const SENSITIVE_DATA_ORIGIN = 0x20;
const FIXED_TPM = 0x02;

// what a TPM answers for the template: the same fields, with its own public id in place of the empty one
function createdFrom(template: Buffer): Buffer {
    return Buffer.concat([template.subarray(0, -2), Buffer.from([0, 32]), Buffer.alloc(32, 5)]);
}

function withAttributes(change: (attributes: number) => number): Buffer {
    const publicArea = createdFrom(derivationKeyTemplate(POLICY));

    publicArea.writeUInt32BE(
        change(publicArea.readUInt32BE(ATTRIBUTES_OFFSET)) >>> 0,
        ATTRIBUTES_OFFSET
    );

    return publicArea;
}

describe('policyOfDerivationKey', () => {
    it('answers the policy of an object made from the template', () => {
        expect(policyOfDerivationKey(createdFrom(derivationKeyTemplate(POLICY)))).toEqual(POLICY);
    });

    it('keeps the template the stores were sealed with', () => {
        expect(derivationKeyTemplate(POLICY).toString('hex')).toBe(
            `0008000b000404b20020${'09'.repeat(32)}0005000b0000`
        );
    });

    it('answers null for an object that a password opens', () => {
        expect(policyOfDerivationKey(withAttributes(value => value | USER_WITH_AUTH))).toBeNull();
    });

    it('answers null for an object whose secret its maker supplied', () => {
        expect(
            policyOfDerivationKey(withAttributes(value => value & ~SENSITIVE_DATA_ORIGIN))
        ).toBeNull();
    });

    it('answers null for an object that can leave the TPM', () => {
        expect(policyOfDerivationKey(withAttributes(value => value & ~FIXED_TPM))).toBeNull();
    });

    it('answers null for an object without a policy', () => {
        expect(
            policyOfDerivationKey(createdFrom(derivationKeyTemplate(Buffer.alloc(0))))
        ).toBeNull();
    });

    it('answers null for an object of another type', () => {
        const publicArea = createdFrom(derivationKeyTemplate(POLICY));

        publicArea.writeUInt16BE(0x0001, 0);

        expect(policyOfDerivationKey(publicArea)).toBeNull();
    });

    it('answers null for bytes after the object', () => {
        const publicArea = Buffer.concat([
            createdFrom(derivationKeyTemplate(POLICY)),
            Buffer.alloc(1)
        ]);

        expect(policyOfDerivationKey(publicArea)).toBeNull();
    });

    it('answers null for a truncated object', () => {
        expect(
            policyOfDerivationKey(createdFrom(derivationKeyTemplate(POLICY)).subarray(0, 40))
        ).toBeNull();
    });
});
