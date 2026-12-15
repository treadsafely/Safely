import { z } from 'zod';

import { zIndexedArray, zIndexedObject } from '@safely/slottree';

export const sMintNodeFlameWallet = zIndexedObject(
    {
        address: z.string()
    },
    value => value.address
);

export const sMintNode = zIndexedObject(
    {
        id: z.string(),
        name: z.string(),
        btcAddress: z.string(),
        flameWallets: zIndexedArray(sMintNodeFlameWallet),
        createdAt: z.number(),
        isArchived: z.boolean()
    },
    value => value.id
);

export type SMintNode = z.infer<typeof sMintNode>;
export type SMintNodeFlameWallet = z.infer<typeof sMintNodeFlameWallet>;

export const sMintNodes = zIndexedArray(sMintNode);
export type SMintNodes = z.infer<typeof sMintNodes>;
