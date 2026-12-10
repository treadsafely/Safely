import type { BtcNetwork, MintNode, MintNodeInput } from '@safely/core';
import {
    BtcAddress,
    isValidMintNodeCommissionBps,
    MINT_NODE_NAME_MAX_LENGTH,
    mintNodeId,
    normalizeMintNodeDelegationKey
} from '@safely/core';

export enum MintNodeFormError {
    INVALID_DELEGATION_KEY = 'mintNodeForm.errors.invalidDelegationKey',
    ALREADY_ADDED = 'mintNodeForm.errors.alreadyAdded',
    INVALID_FEE_ADDRESS = 'mintNodeForm.errors.invalidFeeAddress',
    WRONG_NETWORK = 'mintNodeForm.errors.wrongNetwork',
    INVALID_COMMISSION = 'mintNodeForm.errors.invalidCommission'
}

export type MintNodeFormValues = {
    name: string;
    delegationKey: string;
    feeAddress: string;
    commissionPercent: string;
};

export type MintNodeFormErrors = Partial<Record<keyof MintNodeFormValues, MintNodeFormError>>;

export type MintNodeFormValidation = {
    errors: MintNodeFormErrors;
    result: MintNodeInput | null;
};

const PERCENT = /^\d{1,3}(?:[.,]\d{1,2})?$/;

function parseCommissionBps(value: string): number | null {
    const trimmed = value.trim();
    if (!PERCENT.test(trimmed)) {
        return null;
    }
    const bps = Math.round(Number(trimmed.replace(',', '.')) * 100);
    return isValidMintNodeCommissionBps(bps) ? bps : null;
}

function validateFeeAddress(value: string, network: BtcNetwork): MintNodeFormError | undefined {
    const resolved = BtcAddress.validForNetwork(value);
    if (resolved === null) {
        return MintNodeFormError.INVALID_FEE_ADDRESS;
    }
    return resolved === network ? undefined : MintNodeFormError.WRONG_NETWORK;
}

// an empty field is incomplete rather than wrong, so it blocks the result without an error
export function validateMintNodeForm(
    values: MintNodeFormValues,
    network: BtcNetwork,
    existing: MintNode[]
): MintNodeFormValidation {
    const name = values.name.trim().slice(0, MINT_NODE_NAME_MAX_LENGTH);
    const rawKey = values.delegationKey.trim();
    const feeAddress = values.feeAddress.trim();
    const rawCommission = values.commissionPercent.trim();

    const delegationKey = normalizeMintNodeDelegationKey(rawKey);
    const commissionBps = parseCommissionBps(rawCommission);

    const errors: MintNodeFormErrors = {};
    if (rawKey && !delegationKey) {
        errors.delegationKey = MintNodeFormError.INVALID_DELEGATION_KEY;
    }
    if (feeAddress) {
        errors.feeAddress = validateFeeAddress(feeAddress, network);
    }
    if (rawCommission && commissionBps === null) {
        errors.commissionPercent = MintNodeFormError.INVALID_COMMISSION;
    }

    const hasErrors = Object.values(errors).some(Boolean);
    if (hasErrors || !name || !delegationKey || !feeAddress || commissionBps === null) {
        return { errors, result: null };
    }
    const result = { name, delegationKey, feeAddress, commissionBps };
    const id = mintNodeId(result);
    if (existing.some(node => node.isActive && node.id === id)) {
        return { errors: { delegationKey: MintNodeFormError.ALREADY_ADDED }, result: null };
    }
    return { errors, result };
}
