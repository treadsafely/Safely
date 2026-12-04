import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useDateFormatter } from '@safely/ux';

import { Badge, Cell } from '@mobile/shared/ui';

import { MintNodeLogo } from '../MintNodeLogo';
import { styles } from './MintNodeCard.styles';
import type { MintNode } from '../types';
import { useMintFormat } from '../useMintFormat';

const ACTIVE_SINCE_FORMAT: Intl.DateTimeFormatOptions = { month: 'short', year: 'numeric' };

const joinWithDots = (...parts: string[]) => parts.join(' · ');

type MintNodeCardProps = {
    node: MintNode;
    trailing?: ReactNode;
    onPress?: () => void;
};

export const MintNodeCard = (props: MintNodeCardProps) => {
    const { node, trailing, onPress } = props;
    const { t } = useTranslation();
    const format = useMintFormat();
    const dateFormatter = useDateFormatter(ACTIVE_SINCE_FORMAT);

    return (
        <Cell onPress={onPress}>
            <MintNodeLogo node={node} />
            <Cell.Content>
                <View style={styles.titleRow}>
                    <Cell.Title style={styles.title}>{node.name}</Cell.Title>
                    <Badge style={styles.badge}>
                        {t('mint.node.fee', {
                            value: format.percent(node.commissionPercent)
                        }).toLocaleUpperCase()}
                    </Badge>
                </View>
                <Cell.Subtitle>
                    {joinWithDots(
                        t('mint.node.delegators', { count: node.delegatorsCount }),
                        t('mint.node.activeSince', { date: dateFormatter.format(node.activeSince) })
                    )}
                </Cell.Subtitle>
                <Cell.Subtitle>
                    {t('mint.node.minted', { value: format.flame(node.mintedFlame) })}
                </Cell.Subtitle>
            </Cell.Content>
            {trailing}
        </Cell>
    );
};
