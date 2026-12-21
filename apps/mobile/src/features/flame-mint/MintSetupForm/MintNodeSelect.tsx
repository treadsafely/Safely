import { selectionAsync } from 'expo-haptics';
import { useRef } from 'react';
import { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';

import { MintNodeCard, type MintNode } from '@mobile/entities/flame-mint';
import { Checkmark28, Icon, List, PopupMenu, Switch16 } from '@mobile/shared/ui';
import type { PopupMenuRef } from '@mobile/shared/ui/PopupMenu';

type MintNodeSelectProps = {
    nodes: MintNode[];
    selectedNode: MintNode;
    onSelect: (nodeBtcAddress: string) => void;
};

const SelectedNode = (props: { node: MintNode; progress: SharedValue<number> }) => {
    const { node, progress } = props;

    const animatedOpacity = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 1], [1, 0.56])
    }));

    return (
        <Animated.View style={animatedOpacity}>
            <View pointerEvents="none">
                <List.Group withoutBottomMargin>
                    <MintNodeCard
                        node={node}
                        trailing={<Icon icon={Switch16} color="tertiary" />}
                    />
                </List.Group>
            </View>
        </Animated.View>
    );
};

export const MintNodeSelect = (props: MintNodeSelectProps) => {
    const { nodes, selectedNode, onSelect } = props;
    const popupMenuRef = useRef<PopupMenuRef>(null);

    const handleSelect = (nodeBtcAddress: string) => {
        popupMenuRef.current?.close();
        if (nodeBtcAddress === selectedNode.btcAddress) return;
        void selectionAsync();
        onSelect(nodeBtcAddress);
    };

    return (
        <PopupMenu
            ref={popupMenuRef}
            menuMargin={2}
            variant="fullWidth"
            touchable={progress => <SelectedNode node={selectedNode} progress={progress} />}
        >
            <List.Group withoutBottomMargin variant="divided">
                {nodes.map(node => (
                    <MintNodeCard
                        key={node.btcAddress}
                        node={node}
                        onPress={() => handleSelect(node.btcAddress)}
                        trailing={
                            node.btcAddress === selectedNode.btcAddress && (
                                <Icon icon={Checkmark28} color="accent" />
                            )
                        }
                    />
                ))}
            </List.Group>
        </PopupMenu>
    );
};
