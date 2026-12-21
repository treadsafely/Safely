import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard } from 'react-native';

import { MINT_NODE_NAME_MAX_LENGTH } from '@safely/core';
import { useArchiveMintNode, useMintNodes, useRenameMintNode } from '@safely/ux';

import { Button, Cell, Input, List, Screen, Text } from '@mobile/shared/ui';
import { useCopy } from '@mobile/shared/utils/copy';

import { styles } from './MintNodeModal.styles';

type MintNodeModalProps = StaticScreenProps<{ nodeBtcAddress: string }>;

export const MintNodeModal = (props: MintNodeModalProps) => {
    const { nodeBtcAddress } = props.route.params;
    const { t } = useTranslation();
    const navigation = useNavigation();
    const copy = useCopy();
    const rootNavigation = useNavigation<NativeStackNavigationProp<{ SettingsModal: undefined }>>();
    const node = useMintNodes().find(item => item.btcAddress === nodeBtcAddress);
    const renameNode = useRenameMintNode();
    const { mutateAsync: archiveNode } = useArchiveMintNode();
    const [name, setName] = useState(node?.name ?? '');
    const isGone = !node;

    useEffect(() => {
        if (isGone) navigation.goBack();
    }, [isGone, navigation]);

    if (!node) return null;

    const trimmedName = name.trim();
    const canSave = trimmedName.length > 0 && trimmedName !== node.name && !renameNode.isPending;

    const handleSave = () => {
        if (!canSave) return;
        Keyboard.dismiss();
        renameNode.mutate({ node, name: trimmedName }, { onSuccess: () => navigation.goBack() });
    };

    const handleArchive = () => {
        navigation.navigate('DestructiveConfirmSheet', {
            title: t('mint.archiveNode.title', { name: node.name }),
            message: t('mint.archiveNode.message'),
            sliderLabel: t('mint.archiveNode.slider.label'),
            sliderDescription: t('mint.archiveNode.slider.description'),
            cancelLabel: t('mint.archiveNode.cancel'),
            onConfirm: async () => {
                await archiveNode(node);
                rootNavigation.popTo('SettingsModal');
            }
        });
    };

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.BackButton />
                <Screen.Header.Title>{t('mint.nodes.editTitle')}</Screen.Header.Title>
                <Button
                    hitSlop={12}
                    type="primary"
                    size="small"
                    style={styles.button}
                    onPress={handleSave}
                    disabled={!canSave}
                >
                    {t('common.save')}
                </Button>
            </Screen.Header>
            <Screen.Content>
                <Input>
                    <Input.Label>{t('mint.addNode.name')}</Input.Label>
                    <Input.Field
                        value={name}
                        onChangeText={setName}
                        placeholder={t('mint.nodes.namePlaceholder')}
                        maxLength={MINT_NODE_NAME_MAX_LENGTH}
                        autoCorrect={false}
                        returnKeyType="done"
                        onSubmitEditing={handleSave}
                        withClearButton
                    />
                </Input>

                <List.Group style={styles.group}>
                    <Cell onPress={() => copy(node.btcAddress)}>
                        <Cell.Content>
                            <Cell.Subtitle>{t('mint.addNode.btcAddress')}</Cell.Subtitle>
                            <Cell.Value variant="bodyL" numberOfLines={0}>
                                {node.btcAddress}
                            </Cell.Value>
                        </Cell.Content>
                    </Cell>
                    {node.flameWallets.map(address => (
                        <Cell key={address} onPress={() => copy(address)}>
                            <Cell.Content>
                                <Cell.Subtitle>{t('mint.addNode.flameWallet')}</Cell.Subtitle>
                                <Cell.Value variant="bodyL" numberOfLines={0}>
                                    {address}
                                </Cell.Value>
                            </Cell.Content>
                        </Cell>
                    ))}
                </List.Group>

                <Text variant="bodyM" color="accentRed" style={styles.note} onPress={handleArchive}>
                    {t('mint.archiveNode.action')}
                </Text>
            </Screen.Content>
        </Screen>
    );
};
