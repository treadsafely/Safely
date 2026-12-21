import { z } from 'zod';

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

const sMintNodeLinkParams = z.strictObject({
    node_btc_address: z.string().transform((value, ctx) => {
        const address = BtcAddress.normalize(value);
        if (address === null) {
            ctx.addIssue({ code: 'custom', message: 'invalid BTC address' });
            return z.NEVER;
        }
        return address;
    }),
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

export function mintNodeFromStorage(node: SMintNode): MintNode | null {
    const network = BtcAddress.validForNetwork(node.btcAddress);
    if (!network || BtcAddress.normalize(node.btcAddress) !== node.btcAddress) {
        return null;
    }
    return {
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
