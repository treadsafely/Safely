import type { FC } from 'react';

import { LoaderScreen } from './LoaderScreen';
import { useLoaderStore } from './store';

export const LoaderViewport: FC = () => {
    const isPending = useLoaderStore(state => state.pending > 0);

    return isPending ? <LoaderScreen /> : null;
};
