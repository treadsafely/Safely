import { useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { MintNode, MintNodeInput } from '@safely/core';
import { BtcNetwork, mintNodeFromStorage, mintNodeToStorage } from '@safely/core';
import type { SMintNodes } from '@safely/sync-storage';
import { sMintNode } from '@safely/sync-storage';

import { useActiveAccountStoreSlot, useActiveAccountSyncStorageSlotUpdate } from '../account';
import { useActiveMintWallet } from './api';

const EMPTY_MINT_NODES: SMintNodes = Object.freeze([]) as unknown as SMintNodes;

export class MintNodeAlreadyAddedError extends Error {
    public override readonly name = 'MintNodeAlreadyAddedError';
}

export function useMintNodesNetwork(): BtcNetwork {
    return useActiveMintWallet()?.wallet.network ?? BtcNetwork.MAINNET;
}

function useStoredMintNodes(): SMintNodes {
    return useActiveAccountStoreSlot('mintNodes') ?? EMPTY_MINT_NODES;
}

export function useMintNodeList(): MintNode[] {
    const stored = useStoredMintNodes();
    const network = useMintNodesNetwork();

    return useMemo(
        () =>
            stored
                .map(mintNodeFromStorage)
                .filter(node => node !== null)
                .filter(node => node.network === network),
        [stored, network]
    );
}

export function useMintNodes(): MintNode[] {
    const nodes = useMintNodeList();

    return useMemo(() => nodes.filter(node => node.isActive), [nodes]);
}

function useSetMintNodeActive() {
    const update = useActiveAccountSyncStorageSlotUpdate('mintNodes');
    const stored = useStoredMintNodes();

    return async (id: string, isActive: boolean) => {
        const entry = stored.find(item => item.id === id);
        if (!entry) {
            throw new Error(`node ${id} is not in the list`);
        }
        await update(draft =>
            draft.update(sMintNode.jsonArrayId(entry), nodeDraft =>
                nodeDraft.set('isActive', isActive)
            )
        );
    };
}

export function useAddMintNode() {
    const update = useActiveAccountSyncStorageSlotUpdate('mintNodes');
    const stored = useStoredMintNodes();
    const setActive = useSetMintNodeActive();

    return useMutation<MintNode, Error, MintNodeInput>({
        async mutationFn(input) {
            const entry = mintNodeToStorage(input, Date.now());
            const node = mintNodeFromStorage(entry);
            if (!node) {
                throw new Error('the node cannot be used for minting');
            }

            const existing = stored.find(item => item.id === node.id);
            if (existing?.isActive) {
                throw new MintNodeAlreadyAddedError(`node ${node.id} is already in the list`);
            }
            if (existing) {
                await setActive(node.id, true);
                return { ...node, name: existing.name, createdAt: existing.createdAt };
            }

            await update(draft => draft.push(entry));
            return node;
        }
    });
}

export function useRemoveMintNode() {
    const setActive = useSetMintNodeActive();

    return useMutation<void, Error, MintNode>({
        mutationFn: node => setActive(node.id, false)
    });
}
