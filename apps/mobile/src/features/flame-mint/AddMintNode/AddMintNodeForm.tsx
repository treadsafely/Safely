import { useTranslation } from 'react-i18next';
import { Keyboard, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';

import type { MintNodeInput } from '@safely/core';
import { MINT_NODE_NAME_MAX_LENGTH } from '@safely/core';
import { useMintNodeForm, type MintNodeFormValues } from '@safely/ux';

import { Button, Input, Screen } from '@mobile/shared/ui';

import { styles } from './AddMintNode.styles';

type AddMintNodeFormProps = {
    onNext: (input: MintNodeInput) => void;
};

type FieldProps = {
    field: keyof MintNodeFormValues;
    label: string;
    placeholder: string;
    description?: string;
    multiline?: boolean;
    autoFocus?: boolean;
    keyboardType?: 'decimal-pad';
    maxLength?: number;
};

export const AddMintNodeForm = (props: AddMintNodeFormProps) => {
    const { onNext } = props;
    const { t } = useTranslation();
    const form = useMintNodeForm();

    const handleNext = () => {
        if (!form.result) return;
        Keyboard.dismiss();
        onNext(form.result);
    };

    const renderField = (field: FieldProps) => {
        const error = form.errors[field.field];
        return (
            <Input key={field.field}>
                <Input.Label>{field.label}</Input.Label>
                <Input.Field
                    value={form.values[field.field]}
                    onChangeText={value => form.setValue(field.field, value)}
                    placeholder={field.placeholder}
                    errored={!!error}
                    autoFocus={field.autoFocus}
                    autoCapitalize={field.field === 'name' ? 'words' : 'none'}
                    autoCorrect={false}
                    multiline={field.multiline}
                    keyboardType={field.keyboardType}
                    maxLength={field.maxLength}
                    withClearButton
                />
                {error ? (
                    <Input.Description color="accentRed">{t(error)}</Input.Description>
                ) : (
                    field.description && <Input.Description>{field.description}</Input.Description>
                )}
            </Input>
        );
    };

    return (
        <>
            <Screen.Scrollable
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
            >
                {renderField({
                    field: 'name',
                    label: t('mint.addNode.name'),
                    placeholder: t('mint.addNode.namePlaceholder'),
                    autoFocus: true,
                    maxLength: MINT_NODE_NAME_MAX_LENGTH
                })}
                {renderField({
                    field: 'delegationKey',
                    label: t('mint.addNode.delegationKey'),
                    placeholder: t('mint.addNode.delegationKeyPlaceholder'),
                    multiline: true
                })}
                {renderField({
                    field: 'feeAddress',
                    label: t('mint.addNode.feeAddress'),
                    placeholder: t('mint.addNode.feeAddressPlaceholder'),
                    multiline: true
                })}
                {renderField({
                    field: 'commissionPercent',
                    label: t('mint.addNode.commission'),
                    placeholder: t('mint.addNode.commissionPlaceholder'),
                    description: t('mint.addNode.commissionDescription'),
                    keyboardType: 'decimal-pad'
                })}
            </Screen.Scrollable>
            <KeyboardStickyView>
                <View style={styles.footer}>
                    <Button size="large" disabled={!form.result} onPress={handleNext}>
                        {t('common.next')}
                    </Button>
                </View>
            </KeyboardStickyView>
        </>
    );
};
