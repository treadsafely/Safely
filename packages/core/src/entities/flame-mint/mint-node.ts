import { sha256 } from '@noble/hashes/sha2.js';
import { z } from 'zod';

import { toHex, utf8 } from '@safely/sync/buffer';
import { sMintNode, sMintNodeFlameWallet, type SMintNode } from '@safely/sync-storage';

import type { MintNode, MintNodeInput } from './types';
import { BtcAddress } from '../../blockchain-api/btc/btc-address';
import { FlameAddress } from '../../blockchain-api/flame/flame-address';

export const MINT_NODE_NAME_MAX_LENGTH = 40;

export const MINT_NODE_LINK_PATH = 'add-mint-node';

/* the scheme and host restate APP_URL_SCHEME and UNIVERSAL_LINK_HOST of @safely/ux deep-link.ts */
export const MINT_NODE_LINK_PREFIXES = [
    `safely://${MINT_NODE_LINK_PATH}`,
    `https://link.safely.app/${MINT_NODE_LINK_PATH}`
] as const;

const MINT_NODE_ID_DOMAIN = 'safely/mint-node/v2';

const sMintNodeLinkParams = z.strictObject({
    node_btc_address: z.string().refine(value => BtcAddress.validForNetwork(value) !== null),
    allowed_flame_wallet: z.string().refine(value => FlameAddress.validForNetwork(value) !== null),
    name: z.string().trim().min(1).max(MINT_NODE_NAME_MAX_LENGTH)
});

export function parseMintNodeLinkParams(params: unknown): MintNodeInput | null {
    const result = sMintNodeLinkParams.safeParse(params);
    if (!result.success) {
        return null;
    }
    return {
        name: result.data.name,
        btcAddress: result.data.node_btc_address,
        flameWallet: result.data.allowed_flame_wallet
    };
}

export function mintNodeLinkParams(input: MintNodeInput): Record<string, string> {
    return {
        node_btc_address: input.btcAddress,
        allowed_flame_wallet: input.flameWallet,
        name: input.name
    };
}

export function mintNodeId(btcAddress: string): string {
    return toHex(sha256(utf8(JSON.stringify([MINT_NODE_ID_DOMAIN, btcAddress]))));
}

export function mintNodeFromStorage(node: SMintNode): MintNode | null {
    const network = BtcAddress.validForNetwork(node.btcAddress);
    if (!network || mintNodeId(node.btcAddress) !== node.id) {
        return null;
    }
    return {
        id: node.id,
        name: node.name,
        btcAddress: node.btcAddress,
        flameWallets: node.flameWallets.map(wallet => wallet.address),
        network,
        createdAt: node.createdAt,
        isArchived: node.isArchived
    };
}

export function mintNodeToStorage(input: MintNodeInput, createdAt: number): SMintNode {
    return sMintNode.toJson({
        id: mintNodeId(input.btcAddress),
        name: input.name,
        btcAddress: input.btcAddress,
        flameWallets: [sMintNodeFlameWallet.toJson({ address: input.flameWallet })],
        createdAt,
        isArchived: false
    });
}

export function isMintNodeAvailableFor(node: MintNode, flameAddress: string): boolean {
    return !node.isArchived && node.flameWallets.includes(flameAddress);
}
