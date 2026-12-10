import { useNavigation } from '@react-navigation/core';
import { selectionAsync } from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { useMintNodes, useRemoveMintNode } from '@safely/ux';

import { MintNodeCard, type MintNode } from '@mobile/entities/flame-mint';
import { Checkmark28, Icon, List, Text } from '@mobile/shared/ui';

import { AddMintNodeCell } from '../AddMintNodeCell';
import { styles } from './MintNodeList.styles';

type MintNodeListProps = {
    selectedNodeId: string;
    onSelect: (nodeId: string) => void;
};

export const MintNodeList = (props: MintNodeListProps) => {
    const { selectedNodeId, onSelect } = props;
    const { t } = useTranslation();
    const navigation = useNavigation();
    const nodes = useMintNodes();
    const { mutateAsync: removeNode } = useRemoveMintNode();

    const handleSelect = (nodeId: string) => {
        if (nodeId !== selectedNodeId) void selectionAsync();
        onSelect(nodeId);
    };

    const handleRemove = (node: MintNode) => {
        navigation.navigate('DestructiveConfirmSheet', {
            title: t('mint.removeNode.title', { name: node.name }),
            message: t('mint.removeNode.message'),
            sliderLabel: t('mint.removeNode.slider.label'),
            sliderDescription: t('mint.removeNode.slider.description'),
            cancelLabel: t('mint.removeNode.cancel'),
            onConfirm: () => removeNode(node)
        });
    };

    return (
        <>
            <List.Group withoutBottomMargin variant="divided">
                {nodes.map(node => (
                    <MintNodeCard
                        key={node.id}
                        node={node}
                        onPress={() => handleSelect(node.id)}
                        onLongPress={() => handleRemove(node)}
                        trailing={
                            node.id === selectedNodeId && <Icon icon={Checkmark28} color="accent" />
                        }
                    />
                ))}
                <AddMintNodeCell onAdded={handleSelect} />
            </List.Group>
            {nodes.length > 0 && (
                <Text variant="bodyM" color="tertiary" style={styles.hint}>
                    {t('mint.removeNode.hint')}
                </Text>
            )}
        </>
    );
};
