import { sha256 } from '@noble/hashes/sha2.js';

import { hex, toHex, utf8 } from '@safely/sync/buffer';
import { sMintNode, type SMintNode } from '@safely/sync-storage';

import type { MintNode, MintNodeInput } from './types';
import { BtcAddress } from '../../blockchain-api/btc/btc-address';

export const MINT_NODE_NAME_MAX_LENGTH = 40;

export const MINT_NODE_MAX_COMMISSION_BPS = 10_000;

const HEX_BYTES = /^(?:[0-9a-f]{2})+$/;

const MINT_NODE_ID_DOMAIN = 'safely/mint-node/v1';

export function normalizeMintNodeDelegationKey(value: string): string | null {
    const normalized = value.trim().toLowerCase().replace(/^0x/, '');
    return HEX_BYTES.test(normalized) ? normalized : null;
}

export function isValidMintNodeCommissionBps(bps: number): boolean {
    return Number.isInteger(bps) && bps >= 0 && bps <= MINT_NODE_MAX_COMMISSION_BPS;
}

// the name is left out on purpose: the same node added under another name is the same node
export function mintNodeId(input: Omit<MintNodeInput, 'name'>): string {
    const payload = JSON.stringify([
        MINT_NODE_ID_DOMAIN,
        input.delegationKey,
        input.feeAddress,
        input.commissionBps
    ]);
    return toHex(sha256(utf8(payload)));
}

export function mintNodeFromStorage(node: SMintNode): MintNode | null {
    const network = BtcAddress.validForNetwork(node.feeAddress);
    const delegationKey = normalizeMintNodeDelegationKey(node.delegationKey);
    if (!network || !delegationKey || !isValidMintNodeCommissionBps(node.commissionBps)) {
        return null;
    }
    const params = {
        delegationKey,
        feeAddress: node.feeAddress,
        commissionBps: node.commissionBps
    };
    if (mintNodeId(params) !== node.id) {
        return null;
    }
    return {
        id: node.id,
        name: node.name,
        delegationKey: hex(delegationKey),
        feeAddress: node.feeAddress,
        commissionBps: node.commissionBps,
        network,
        createdAt: node.createdAt,
        isActive: node.isActive
    };
}

export function mintNodeToStorage(input: MintNodeInput, createdAt: number): SMintNode {
    return sMintNode.toJson({ ...input, id: mintNodeId(input), createdAt, isActive: true });
}
