import { useMutation } from '@tanstack/react-query';
import { useMemo } from 'react';

import type { MintNode, MintNodeInput } from '@safely/core';
import {
    BtcNetwork,
    isMintNodeAvailableFor,
    mintNodeFromStorage,
    mintNodeToStorage
} from '@safely/core';
import type { SMintNodes } from '@safely/sync-storage';
import { sMintNode, sMintNodeFlameWallet } from '@safely/sync-storage';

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

    return useMemo(() => nodes.filter(node => !node.isArchived), [nodes]);
}

export function useAvailableMintNodes(): MintNode[] {
    const nodes = useMintNodeList();
    const flameAddress = useActiveMintWallet()?.flameAddress ?? null;

    return useMemo(
        () =>
            flameAddress === null
                ? []
                : nodes.filter(node => isMintNodeAvailableFor(node, flameAddress)),
        [nodes, flameAddress]
    );
}

function useStoredMintNode() {
    const stored = useStoredMintNodes();

    return (btcAddress: string) => {
        const entry = stored.find(item => item.btcAddress === btcAddress);
        if (!entry) {
            throw new Error(`node ${btcAddress} is not in the list`);
        }
        return entry;
    };
}

export function useAddMintNode() {
    const update = useActiveAccountSyncStorageSlotUpdate('mintNodes');
    const stored = useStoredMintNodes();

    return useMutation<void, Error, MintNodeInput>({
        async mutationFn(input) {
            const existing = stored.find(item => item.btcAddress === input.btcAddress);
            if (!existing) {
                const entry = mintNodeToStorage(input, Date.now());
                await update(draft => draft.push(entry));
                return;
            }

            const hasWallet = existing.flameWallets.some(
                wallet => wallet.address === input.flameWallet
            );
            if (hasWallet && !existing.isArchived) {
                throw new MintNodeAlreadyAddedError(
                    `node ${existing.btcAddress} is already in the list`
                );
            }

            await update(draft =>
                draft.update(sMintNode.jsonArrayId(existing), node => {
                    node.set('isArchived', false);
                    if (!hasWallet) {
                        node.at('flameWallets').push(
                            sMintNodeFlameWallet.toJson({ address: input.flameWallet })
                        );
                    }
                })
            );
        }
    });
}

export function useArchiveMintNode() {
    const update = useActiveAccountSyncStorageSlotUpdate('mintNodes');
    const find = useStoredMintNode();

    return useMutation<void, Error, MintNode>({
        mutationFn: node =>
            update(draft =>
                draft.update(sMintNode.jsonArrayId(find(node.btcAddress)), nodeDraft =>
                    nodeDraft.set('isArchived', true)
                )
            )
    });
}

export function useRenameMintNode() {
    const update = useActiveAccountSyncStorageSlotUpdate('mintNodes');
    const find = useStoredMintNode();

    return useMutation<void, Error, { node: MintNode; name: string }>({
        mutationFn: ({ node, name }) =>
            update(draft =>
                draft.update(sMintNode.jsonArrayId(find(node.btcAddress)), nodeDraft =>
                    nodeDraft.set('name', name)
                )
            )
    });
}
