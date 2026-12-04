import { useNavigation } from '@react-navigation/core';

import { MintNodeCard, type MintNode } from '@mobile/entities/flame-mint';
import { ChevronRight16, Icon, List } from '@mobile/shared/ui';

type MintNodeSelectProps = {
    selectedNode: MintNode;
    onSelect: (nodeId: string) => void;
};

export const MintNodeSelect = (props: MintNodeSelectProps) => {
    const { selectedNode, onSelect } = props;
    const navigation = useNavigation();

    const handlePress = () => {
        navigation.navigate('MintNodeSelectModal', { selectedNodeId: selectedNode.id, onSelect });
    };

    return (
        <List.Group withoutBottomMargin>
            <MintNodeCard
                node={selectedNode}
                onPress={handlePress}
                trailing={<Icon icon={ChevronRight16} color="tertiary" />}
            />
        </List.Group>
    );
};
