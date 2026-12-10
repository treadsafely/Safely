import { z } from 'zod';

import { zIndexedArray, zIndexedObject } from '@safely/slottree';

export const sMintNode = zIndexedObject(
    {
        id: z.string(),
        name: z.string(),
        delegationKey: z.string(),
        feeAddress: z.string(),
        commissionBps: z.number().int(),
        createdAt: z.number(),
        isActive: z.boolean()
    },
    value => value.id
);

export type SMintNode = z.infer<typeof sMintNode>;

export const sMintNodes = zIndexedArray(sMintNode);
export type SMintNodes = z.infer<typeof sMintNodes>;
