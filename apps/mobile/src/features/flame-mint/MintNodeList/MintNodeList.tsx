import { selectionAsync } from 'expo-haptics';

import { MintNodeCard, useFlameMint } from '@mobile/entities/flame-mint';
import { Checkmark28, Icon, List } from '@mobile/shared/ui';

type MintNodeListProps = {
    selectedNodeId: string;
    onSelect: (nodeId: string) => void;
};

export const MintNodeList = (props: MintNodeListProps) => {
    const { selectedNodeId, onSelect } = props;
    const { nodes } = useFlameMint();

    const handleSelect = (nodeId: string) => {
        if (nodeId !== selectedNodeId) void selectionAsync();
        onSelect(nodeId);
    };

    return (
        <List.Group withoutBottomMargin variant="divided">
            {nodes.map(node => (
                <MintNodeCard
                    key={node.id}
                    node={node}
                    onPress={() => handleSelect(node.id)}
                    trailing={
                        node.id === selectedNodeId && <Icon icon={Checkmark28} color="accent" />
                    }
                />
            ))}
        </List.Group>
    );
};
