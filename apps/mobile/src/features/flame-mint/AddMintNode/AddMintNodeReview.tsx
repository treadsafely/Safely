import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { MintNodeInput } from '@safely/core';
import { MintNodeAlreadyAddedError, useAddMintNode } from '@safely/ux';

import { Button, List, Screen, Text, TransactionCell } from '@mobile/shared/ui';

import { styles } from './AddMintNode.styles';

type AddMintNodeReviewProps = {
    input: MintNodeInput;
    onAdded: () => void;
};

export const AddMintNodeReview = (props: AddMintNodeReviewProps) => {
    const { input, onAdded } = props;
    const { t } = useTranslation();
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
                            title={t('mint.addNode.btcAddress')}
                            value={input.btcAddress}
                        />
                        <TransactionCell
                            title={t('mint.addNode.flameWallet')}
                            value={input.flameWallet}
                            showDivider={false}
                        />
                    </List.Group>
                </List>
                {isDuplicate && (
                    <Text textAlign="center" variant="bodyM" color="accentRed">
                        {t('mint.addNode.alreadyAdded')}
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
