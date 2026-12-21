import { useCallback } from 'react';

import { useActiveMintWallet, useMintNodes, useSubmitMint } from '@safely/ux';

import { burnPerPeriodOf, type MintPlan } from '@mobile/entities/flame-mint';

export function useConfirmMint() {
    const mintWallet = useActiveMintWallet();
    const nodes = useMintNodes();
    const { mutateAsync: submit } = useSubmitMint();

    return useCallback(
        async (plan: MintPlan) => {
            const node = nodes.find(item => item.btcAddress === plan.nodeBtcAddress);
            if (!mintWallet || !node) {
                throw new Error('the mint wallet or the node is gone');
            }
            return await submit({
                plan: {
                    nodeBtcAddress: node.btcAddress,
                    flameAddress: mintWallet.flameAddress,
                    burnPerPeriod: burnPerPeriodOf(plan),
                    durationBlocks: plan.durationBlocks
                },
                node
            });
        },
        [mintWallet, nodes, submit]
    );
}
