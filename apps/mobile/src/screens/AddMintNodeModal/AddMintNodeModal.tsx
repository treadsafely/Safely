import { useNavigation } from '@react-navigation/core';
import type { StaticScreenProps } from '@react-navigation/native';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { parseMintNodeLinkParams } from '@safely/core';
import { useHasAccount, useToast } from '@safely/ux';

import { AddMintNodeReview } from '@mobile/features/flame-mint';
import { Screen } from '@mobile/shared/ui';

type AddMintNodeModalProps = StaticScreenProps<Record<string, unknown> | undefined>;

export const AddMintNodeModal = (props: AddMintNodeModalProps) => {
    const { params } = props.route;
    const { t } = useTranslation();
    const navigation = useNavigation();
    const toast = useToast();
    const hasAccount = useHasAccount();

    const input = useMemo(() => parseMintNodeLinkParams(params ?? {}), [params]);
    const rejection = useMemo(() => {
        if (!input) return 'mint.addNode.errors.invalidLink';
        if (!hasAccount) return 'mint.addNode.errors.noAccount';
        return null;
    }, [input, hasAccount]);

    useEffect(() => {
        if (rejection === null) return;
        toast({ message: t(rejection), type: 'error' });
        navigation.goBack();
    }, [rejection, toast, t, navigation]);

    const handleAdded = () => {
        toast({ message: t('mint.addNode.added'), type: 'success' });
        navigation.goBack();
    };

    if (!input || rejection !== null) return null;

    return (
        <Screen>
            <Screen.Header>
                <Screen.Header.Title />
                <Screen.Header.CloseButton />
            </Screen.Header>
            <AddMintNodeReview input={input} onAdded={handleAdded} />
        </Screen>
    );
};
