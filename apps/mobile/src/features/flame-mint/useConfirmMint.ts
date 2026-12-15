import { useCallback } from 'react';

import { BTC_ASSET, BtcAssetAmount, toBig } from '@safely/core';
import { useActiveMintWallet, useMintNodes, useSubmitMint } from '@safely/ux';

import { useFlameMint, type MintPlan } from '@mobile/entities/flame-mint';

export function useConfirmMint() {
    const mint = useFlameMint();
    const mintWallet = useActiveMintWallet();
    const nodes = useMintNodes();
    const { mutateAsync: submit } = useSubmitMint();

    return useCallback(
        async (plan: MintPlan) => {
            const node = nodes.find(item => item.btcAddress === plan.nodeBtcAddress);
            if (!mintWallet || !node) {
                throw new Error('the mint wallet or the node is gone');
            }
            await submit({
                plan: {
                    nodeBtcAddress: node.btcAddress,
                    flameAddress: mintWallet.flameAddress,
                    burnPerPeriod: BtcAssetAmount.fromRelativeAmount(
                        toBig(plan.burnPerDayBtc).round(BTC_ASSET.decimals, 0)
                    )
                },
                node,
                replaces: mint.activeCommitment
            });
        },
        [mint.activeCommitment, mintWallet, nodes, submit]
    );
}
