import { patch, type DeepReadonly } from '@safely/slottree';

import { sMintNodes, sPortfolios, type SMintNodes, type SPortfolios } from './schemas';
import type { SPortfolio as SPortfolioV7, SPortfolioFlameDevnet } from '../v7';
import { syncedStorageV7 } from '../v7/structure';

const syncedStorageSchema = syncedStorageV7.schema.extend({
    portfolios: sPortfolios,
    mintNodes: sMintNodes
});

function isBip39Type(type: DeepReadonly<SPortfolioV7['type']>): type is 'BIP39' {
    return type === 'BIP39';
}

function isFlameDevnetPortfolio(
    portfolio: DeepReadonly<SPortfolioV7>
): portfolio is DeepReadonly<SPortfolioFlameDevnet> {
    return portfolio.type === 'FLAME_DEVNET';
}

export const syncedStorageV8 = {
    version: 8,
    schema: syncedStorageSchema,
    initial: {
        ...syncedStorageV7.initial,
        portfolios: [] as SPortfolios,
        mintNodes: [] as SMintNodes
    },
    projectUp: patch(syncedStorageV7.schema, syncedStorageSchema, draft =>
        draft
            .deleteEach(['portfolios'], isFlameDevnetPortfolio)
            .updateEach(['portfolios'], portfolio =>
                portfolio.when(['type'], isBip39Type, bip39 => bip39.newField('flame', null))
            )
            .newField('mintNodes', [])
    ),
    projectDown: patch(syncedStorageSchema, syncedStorageV7.schema, draft =>
        draft
            .updateEach(['portfolios'], portfolio =>
                portfolio.when(['type'], isBip39Type, bip39 => bip39.deleteField('flame'))
            )
            .deleteField('mintNodes')
    )
} as const;
