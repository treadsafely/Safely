import { View } from 'react-native';

import { Text } from '@mobile/shared/ui';

import type { MintNode } from '../types';
import { styles } from './MintNodeLogo.styles';

type MintNodeLogoProps = {
    node: MintNode;
    size?: number;
};

export const MintNodeLogo = (props: MintNodeLogoProps) => {
    const { node, size = 40 } = props;

    return (
        <View style={styles.container(node.color, size)}>
            <Text style={styles.emoji(size)}>{node.emoji}</Text>
        </View>
    );
};
