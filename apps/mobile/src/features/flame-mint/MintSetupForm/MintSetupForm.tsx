import { Trans, useTranslation } from 'react-i18next';
import { Keyboard, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';

import { LinkingProtocol, useLinking } from '@safely/ux';

import {
    MINT_LEARN_MORE_URL,
    MintNodeCard,
    useMintFormat,
    type MintNode,
    type MintPlan
} from '@mobile/entities/flame-mint';
import {
    AmountInput,
    Button,
    Cell,
    List,
    Screen,
    Slider,
    TableCell,
    Text
} from '@mobile/shared/ui';

import { MintNodeSelect } from './MintNodeSelect';
import { styles } from './MintSetupForm.styles';
import { useMintSetupForm } from './useMintSetupForm';

type MintNodeFieldProps = {
    nodes: MintNode[];
    node: MintNode | null;
    onSelect: (nodeBtcAddress: string) => void;
};

const MintNodeField = (props: MintNodeFieldProps) => {
    const { nodes, node, onSelect } = props;
    const { t } = useTranslation();

    if (!node) {
        return (
            <List.Group withoutBottomMargin>
                <Cell>
                    <Cell.Content>
                        <Cell.Title>{t('mint.setup.noNodes')}</Cell.Title>
                    </Cell.Content>
                </Cell>
            </List.Group>
        );
    }

    if (nodes.length === 1) {
        return (
            <List.Group withoutBottomMargin>
                <MintNodeCard node={node} />
            </List.Group>
        );
    }

    return <MintNodeSelect nodes={nodes} selectedNode={node} onSelect={onSelect} />;
};

type MintSetupFormProps = {
    onContinue: (plan: MintPlan) => void;
};

export const MintSetupForm = (props: MintSetupFormProps) => {
    const { onContinue } = props;
    const { t } = useTranslation();
    const format = useMintFormat();
    const form = useMintSetupForm();
    const { openURL } = useLinking();

    const handleLearnMore = () => {
        void openURL(MINT_LEARN_MORE_URL, {
            allowedProtocols: [LinkingProtocol.HTTPS],
            preferInApp: true
        });
    };

    const handleSubmit = () => {
        if (!form.plan) return;
        Keyboard.dismiss();
        onContinue(form.plan);
    };

    return (
        <>
            <Screen.Scrollable
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
            >
                <View style={styles.titleBox}>
                    <Text textAlign="center" variant="titleM">
                        {t(`mint.setup.title.${form.mode}`)}
                    </Text>
                    <Text textAlign="center" variant="bodyL" color="secondary">
                        {t('mint.setup.subtitle')}
                    </Text>
                </View>

                <List>
                    <AmountInput
                        label={t('mint.setup.amountTitle')}
                        decimals={form.decimals}
                        decimalSeparator={form.decimalSeparator}
                        value={form.amountText}
                        onChangeText={form.changeAmountText}
                        placeholder="0"
                        errored={form.exceedsReserve || form.isBelowMinimum}
                        currencySymbol={t('mint.setup.perDaySuffix', {
                            symbol: form.currencySymbol
                        })}
                        formattedAlternativeAmount={form.alternativeAmount}
                        onSwitchFiatMode={form.switchInputType}
                    />
                    {form.exceedsReserve && (
                        <Text style={styles.reserve} variant="bodyM" color="accentRed">
                            {t('mint.setup.exceedsReserve', { value: format.btc(form.maxAmount) })}
                        </Text>
                    )}
                    {form.isBelowMinimum && !form.exceedsReserve && (
                        <Text style={styles.reserve} variant="bodyM" color="accentRed">
                            {t('mint.setup.belowMinimum', { value: format.btc(form.minAmount) })}
                        </Text>
                    )}
                    <View style={styles.sliderBox}>
                        <Slider progress={form.sliderProgress} onChange={form.setSliderProgress} />
                        <Text textAlign="right" variant="bodyM" color="tertiary" monospace>
                            {t('mint.setup.balance', { value: format.btc(form.maxAmount) })}
                        </Text>
                    </View>
                </List>

                <List>
                    <List.Title>{t('mint.setup.forecastTitle')}</List.Title>
                    <List.Group withoutBottomMargin>
                        <TableCell>
                            <TableCell.Column leading>
                                <TableCell.Label numberOfLines={0}>
                                    {t('mint.setup.duration')}
                                </TableCell.Label>
                            </TableCell.Column>
                            <TableCell.Column style={styles.trailingColumn}>
                                <TableCell.Value>
                                    {form.forecast
                                        ? t('mint.days', { count: form.forecast.days })
                                        : '—'}
                                </TableCell.Value>
                            </TableCell.Column>
                        </TableCell>
                        <TableCell>
                            <TableCell.Column leading>
                                <TableCell.Label numberOfLines={0}>
                                    {t('mint.setup.expected')}
                                </TableCell.Label>
                            </TableCell.Column>
                            <TableCell.Column style={styles.trailingColumn}>
                                <TableCell.Value>
                                    {form.forecast
                                        ? t('mint.approximately', {
                                              value: format.flame(form.forecast.expectedFlame)
                                          })
                                        : '—'}
                                </TableCell.Value>
                            </TableCell.Column>
                        </TableCell>
                    </List.Group>
                </List>

                <List>
                    <List.Title>{t('mint.setup.nodeTitle')}</List.Title>
                    <MintNodeField
                        nodes={form.nodes}
                        node={form.node}
                        onSelect={form.setNodeBtcAddress}
                    />
                    <List.Footer>
                        <Text variant="bodyM" color="tertiary">
                            <Trans
                                i18nKey="mint.setup.nodeFooter"
                                components={{
                                    a: (
                                        <Text
                                            variant="bodyM"
                                            color="secondary"
                                            onPress={handleLearnMore}
                                        />
                                    )
                                }}
                            />
                        </Text>
                    </List.Footer>
                </List>
            </Screen.Scrollable>
            <KeyboardStickyView>
                <View style={styles.footer}>
                    <Button size="large" disabled={!form.canSubmit} onPress={handleSubmit}>
                        {t('common.next')}
                    </Button>
                </View>
            </KeyboardStickyView>
        </>
    );
};
