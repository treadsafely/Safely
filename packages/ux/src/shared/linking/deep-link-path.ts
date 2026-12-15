import { MINT_NODE_LINK_PATH } from '@safely/core';

import { defineDeepLinkPaths } from './define-deep-link-paths';

export const DEEP_LINK_PATHS = defineDeepLinkPaths({
    tabs: { segment: 'tab', updates: 'updates' },
    addMintNode: MINT_NODE_LINK_PATH
});
