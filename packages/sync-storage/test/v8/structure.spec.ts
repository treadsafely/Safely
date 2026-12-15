import { describe, expect, it } from 'vitest';

import { createStorage, defineVersionHList, hCons, hNil } from '@safely/slottree';

import { syncedStorageVersions } from '../../src';
import { syncedStorageV1 } from '../../src/v1/structure';
import { syncedStorageV2 } from '../../src/v2/structure';
import { syncedStorageV3 } from '../../src/v3/structure';
import { syncedStorageV4 } from '../../src/v4/structure';
import { syncedStorageV5 } from '../../src/v5/structure';
import { syncedStorageV6 } from '../../src/v6/structure';
import {
    sContact,
    sDerivation,
    sPortfolioBip39 as sPortfolioBip39V7,
    sPortfolioFlameDevnet
} from '../../src/v7';
import { syncedStorageV7 } from '../../src/v7/structure';
import { sMintNode, sMintNodeFlameWallet, sPortfolioBip39 } from '../../src/v8';

const versionsV7 = defineVersionHList(
    hCons(
        syncedStorageV7,
        hCons(
            syncedStorageV6,
            hCons(
                syncedStorageV5,
                hCons(
                    syncedStorageV4,
                    hCons(syncedStorageV3, hCons(syncedStorageV2, hCons(syncedStorageV1, hNil)))
                )
            )
        )
    )
);

const deviceV7 = Buffer.from('device-v7');
const deviceV8 = Buffer.from('device-v8');

const contact = sContact.toJson({
    id: 'contact-1',
    addresses: [],
    meta: { name: 'Alice', color: 'red' },
    createdAt: 1
});

const node = sMintNode.toJson({
    id: 'node-id',
    name: 'My node',
    btcAddress: 'bc1-node-address',
    flameWallets: [sMintNodeFlameWallet.toJson({ address: 'flame-wallet' })],
    createdAt: 2,
    isArchived: false
});

const meta = { name: 'Portfolio', icon: { type: 'emoji' as const, value: '🙂' } };

const bip39Fields = {
    type: 'BIP39' as const,
    id: { source: 'IMPORTED' as const, mnemonicHash: 'hash', networkType: 'TESTNET' as const },
    meta,
    secretRevealedStatus: null,
    encryptedSecret: 'encrypted-mnemonic',
    derivations: [sDerivation.toJson({ index: 0, chains: { btc: { xpub: 'xpub-0' } } })]
};

const bip39V7 = sPortfolioBip39V7.toJson(bip39Fields);

const flame = {
    encryptedViewKey: 'encrypted-view-key',
    receivingAddress: 't1examplei1key',
    trackingAddress: 't1example',
    predicate: 'ab'.repeat(32)
};

const devnet = sPortfolioFlameDevnet.toJson({
    type: 'FLAME_DEVNET',
    id: { mnemonicHash: 'devnet-hash' },
    meta: { ...meta, name: 'Devnet' },
    encryptedSecret: 'encrypted-devnet-mnemonic',
    flame
});

function createReplicas() {
    const v7 = createStorage({ authorId: deviceV7, versions: versionsV7 });
    v7.transaction(draft => {
        draft.at('contacts').push(contact);
        draft.at('portfolios').push(bip39V7);
        draft.at('portfolios').push(devnet);
    });

    const v8 = createStorage({ authorId: deviceV8, versions: syncedStorageVersions });
    v8.addAuthor(deviceV7, 7);
    v8.merge(v7.export());

    return { v7, v8 };
}

describe('synced storage v8', () => {
    it('opens a v7 snapshot with an empty node list', () => {
        const { v8 } = createReplicas();

        expect(v8.get().mintNodes).toEqual([]);
        expect(v8.get().contacts).toEqual([contact]);
    });

    it('keeps nodes away from a v7 device while its edits still flow both ways', () => {
        const { v7, v8 } = createReplicas();

        v8.transaction(draft => {
            draft.at('mintNodes').push(node);
        });
        v7.merge(v8.export());

        expect(v7.get()).not.toHaveProperty('mintNodes');

        v7.transaction(draft => {
            draft.at('contacts').remove(contact.__setId);
        });
        v8.merge(v7.export());

        expect(v8.get().contacts).toEqual([]);
        expect(v8.get().mintNodes).toEqual([node]);
    });

    it('does not bring back a node a v8 device removed', () => {
        const { v7, v8 } = createReplicas();
        v8.transaction(draft => {
            draft.at('mintNodes').push(node);
        });
        v7.merge(v8.export());
        v8.transaction(draft => {
            draft.at('mintNodes').remove(node.__setId);
        });
        v8.merge(v7.export());

        expect(v8.get().mintNodes).toEqual([]);
    });

    it('drops devnet wallets and opens a v7 BIP-39 wallet without Flame', () => {
        const { v8 } = createReplicas();

        expect(v8.get().portfolios).toEqual([
            sPortfolioBip39.toJson({ ...bip39Fields, flame: null })
        ]);
    });

    it('shows a testnet wallet with Flame to a v7 device as a plain BIP-39 wallet', () => {
        const { v7, v8 } = createReplicas();
        const id = { ...bip39Fields.id, mnemonicHash: 'flame-hash' };
        const withFlame = sPortfolioBip39.toJson({ ...bip39Fields, id, flame });

        v8.transaction(draft => {
            draft.at('portfolios').push(withFlame);
        });
        v7.merge(v8.export());

        expect(v7.get().portfolios).toContainEqual(
            sPortfolioBip39V7.toJson({ ...bip39Fields, id })
        );

        v7.transaction(draft => {
            draft.at('portfolios').update(withFlame.__setId, portfolioDraft => {
                portfolioDraft.set('meta', { ...meta, name: 'Renamed' });
            });
        });
        v8.merge(v7.export());

        expect(v8.get().portfolios).toContainEqual(
            sPortfolioBip39.toJson({
                ...bip39Fields,
                id,
                meta: { ...meta, name: 'Renamed' },
                flame
            })
        );
    });
});
