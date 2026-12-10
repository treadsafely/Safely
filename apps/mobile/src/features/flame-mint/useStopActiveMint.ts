import { useCallback } from 'react';

import { useStopMint } from '@safely/ux';

import { useFlameMint } from '@mobile/entities/flame-mint';

export function useStopActiveMint() {
    const { activeCommitment } = useFlameMint();
    const { mutateAsync: stopMint, isPending } = useStopMint();

    const stop = useCallback(async () => {
        if (!activeCommitment) {
            return;
        }
        await stopMint({ commitmentId: activeCommitment.id, refundReserve: true });
    }, [activeCommitment, stopMint]);

    return { stop, isPending };
}
