import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { MintNode, MintNodeInput } from '@safely/core';
import { MintNodeAlreadyAddedError, MintNodeFormError, useAddMintNode } from '@safely/ux';

import { useMintFormat } from '@mobile/entities/flame-mint';
import { Button, List, Screen, Text, TransactionCell } from '@mobile/shared/ui';

import { styles } from './AddMintNode.styles';

type AddMintNodeReviewProps = {
    input: MintNodeInput;
    onAdded: (node: MintNode) => void;
};

export const AddMintNodeReview = (props: AddMintNodeReviewProps) => {
    const { input, onAdded } = props;
    const { t } = useTranslation();
    const format = useMintFormat();
    const addNode = useAddMintNode();

    const handleConfirm = () => addNode.mutate(input, { onSuccess: onAdded });
    const isDuplicate = addNode.error instanceof MintNodeAlreadyAddedError;

    return (
        <>
            <Screen.Scrollable contentContainerStyle={styles.content}>
                <View style={styles.titleBox}>
                    <Text textAlign="center" variant="titleM">
                        {t('mint.addNode.reviewTitle')}
                    </Text>
                    <Text textAlign="center" variant="bodyL" color="secondary">
                        {t('mint.addNode.reviewSubtitle')}
                    </Text>
                </View>
                <List>
                    <List.Group style={styles.group}>
                        <TransactionCell title={t('mint.addNode.name')} value={input.name} />
                        <TransactionCell
                            title={t('mint.addNode.delegationKey')}
                            value={input.delegationKey}
                        />
                        <TransactionCell
                            title={t('mint.addNode.feeAddress')}
                            value={input.feeAddress}
                        />
                        <TransactionCell
                            title={t('mint.addNode.commission')}
                            value={format.percent(input.commissionBps / 100)}
                            showDivider={false}
                        />
                    </List.Group>
                </List>
                {isDuplicate && (
                    <Text textAlign="center" variant="bodyM" color="accentRed">
                        {t(MintNodeFormError.ALREADY_ADDED)}
                    </Text>
                )}
            </Screen.Scrollable>
            <View style={styles.footer}>
                <Button
                    size="large"
                    isLoading={addNode.isPending}
                    disabled={addNode.isPending || isDuplicate}
                    onPress={handleConfirm}
                >
                    {t('mint.addNode.confirm')}
                </Button>
            </View>
        </>
    );
};
