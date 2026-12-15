import type { ReactNode } from 'react';

import type { MintNode } from '@safely/core';

import { Cell } from '@mobile/shared/ui';

import { MintNodeLogo } from '../MintNodeLogo';

type MintNodeCardProps = {
    node: MintNode;
    trailing?: ReactNode;
    onPress?: () => void;
    onLongPress?: () => void;
};

export const MintNodeCard = (props: MintNodeCardProps) => {
    const { node, trailing, onPress, onLongPress } = props;

    return (
        <Cell onPress={onPress} onLongPress={onLongPress}>
            <MintNodeLogo node={node} />
            <Cell.Content>
                <Cell.Title numberOfLines={1}>{node.name}</Cell.Title>
                <Cell.Subtitle numberOfLines={1} ellipsizeMode="middle">
                    {node.btcAddress}
                </Cell.Subtitle>
            </Cell.Content>
            {trailing}
        </Cell>
    );
};
