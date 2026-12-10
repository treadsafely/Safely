import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { MintNode } from '@safely/core';

import { Badge, Cell } from '@mobile/shared/ui';

import { mintNodeCommissionPercent } from '../mint-forecast';
import { MintNodeLogo } from '../MintNodeLogo';
import { styles } from './MintNodeCard.styles';
import { useMintFormat } from '../useMintFormat';

type MintNodeCardProps = {
    node: MintNode;
    trailing?: ReactNode;
    onPress?: () => void;
    onLongPress?: () => void;
};

export const MintNodeCard = (props: MintNodeCardProps) => {
    const { node, trailing, onPress, onLongPress } = props;
    const { t } = useTranslation();
    const format = useMintFormat();

    return (
        <Cell onPress={onPress} onLongPress={onLongPress}>
            <MintNodeLogo node={node} />
            <Cell.Content>
                <View style={styles.titleRow}>
                    <Cell.Title style={styles.title}>{node.name}</Cell.Title>
                    <Badge style={styles.badge}>
                        {t('mint.node.fee', {
                            value: format.percent(mintNodeCommissionPercent(node))
                        }).toLocaleUpperCase()}
                    </Badge>
                </View>
                <Cell.Subtitle numberOfLines={1} ellipsizeMode="middle">
                    {t('mint.node.feeTo', { address: node.feeAddress })}
                </Cell.Subtitle>
            </Cell.Content>
            {trailing}
        </Cell>
    );
};
