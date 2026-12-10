import { View } from 'react-native';

import type { MintNode } from '@safely/core';

import { Text } from '@mobile/shared/ui';

import { styles } from './MintNodeLogo.styles';

type MintNodeLogoProps = {
    node: MintNode;
    size?: number;
};

export const MintNodeLogo = (props: MintNodeLogoProps) => {
    const { node, size = 40 } = props;
    const [initial = ''] = Array.from(node.name.trim());

    return (
        <View style={styles.container(size)}>
            <Text style={styles.initial(size)}>{initial.toLocaleUpperCase()}</Text>
        </View>
    );
};
