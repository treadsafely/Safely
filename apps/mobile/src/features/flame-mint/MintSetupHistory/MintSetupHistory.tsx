import { useNavigation } from '@react-navigation/core';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { SPACE } from '@safely/core';

import {
    summarizeMintSetup,
    useFlameMint,
    useMintFormat,
    type MintSetup
} from '@mobile/entities/flame-mint';
import { Cell, Text } from '@mobile/shared/ui';

import { resolveDayTitle, useMintDayTitles } from '../MintBurnList';
import { MintSetupActiveBadge, useMintSetupPeriodLabel } from '../MintSetupActiveBadge';
import { styles } from './MintSetupHistory.styles';

export const MintSetupHistory = () => {
    const mint = useFlameMint();
    const dayTitles = useMintDayTitles();
    const now = Date.now();

    return (
        <View style={styles.container}>
            {mint.setups.map(setup => (
                <View key={setup.id}>
                    <View style={styles.dateTitle}>
                        <Text color="primary" variant="labelM" textTransform="capitalize">
                            {resolveDayTitle(
                                new Date(setup.endedAt ?? setup.startedAt),
                                now,
                                dayTitles
                            )}
                        </Text>
                    </View>
                    <MintSetupItem setup={setup} />
                </View>
            ))}
        </View>
    );
};

type MintSetupItemProps = {
    setup: MintSetup;
};

const MintSetupItem = (props: MintSetupItemProps) => {
    const { setup } = props;
    const { t } = useTranslation();
    const navigation = useNavigation();
    const mint = useFlameMint();
    const format = useMintFormat();
    const periodLabel = useMintSetupPeriodLabel();

    const node = mint.nodes.find(item => item.id === setup.plan.nodeId);
    const summary = summarizeMintSetup(setup, mint.history, node?.commissionPercent ?? 0);
    const burnsLabel =
        summary.burnCount > 0
            ? t('mint.setups.burns', { count: summary.burnCount })
            : t('mint.setups.firstBurnSoon');

    return (
        <Cell
            containerStyle={styles.item}
            showDivider={false}
            onPress={() => navigation.navigate('MintSetupScreen', { setupId: setup.id })}
        >
            <Cell.Content>
                <Cell.Row>
                    <View style={styles.titleRow}>
                        <Cell.Title>
                            {t('mint.setups.setupTitle', { index: setup.index })}
                        </Cell.Title>
                        <MintSetupActiveBadge setup={setup} />
                    </View>
                    {summary.mintedFlame > 0 && (
                        <Cell.Value color="accentGreen">
                            {`+${SPACE.THSP}${format.flame(summary.mintedFlame)}`}
                        </Cell.Value>
                    )}
                </Cell.Row>
                <Cell.Row>
                    <Cell.Subtitle color="secondary">
                        {node
                            ? `${t('mint.perDay', { value: format.btc(setup.plan.burnPerDayBtc) })} · ${node.name}`
                            : t('mint.perDay', { value: format.btc(setup.plan.burnPerDayBtc) })}
                    </Cell.Subtitle>
                    {summary.burnedBtc > 0 && (
                        <Cell.Subvalue>{`−${SPACE.THSP}${format.btc(summary.burnedBtc)}`}</Cell.Subvalue>
                    )}
                </Cell.Row>
                <Cell.Subtitle>{`${periodLabel(setup)} · ${burnsLabel}`}</Cell.Subtitle>
            </Cell.Content>
        </Cell>
    );
};
