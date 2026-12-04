import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    header: {
        alignItems: 'center',
        paddingHorizontal: theme.spacing[32],
        paddingTop: theme.spacing[32],
        paddingBottom: theme.spacing[24],
        gap: theme.spacing[12]
    },
    logo: {
        padding: theme.spacing[12]
    },
    amounts: {
        gap: theme.spacing[4]
    },
    list: {
        paddingHorizontal: theme.spacing[8]
    },
    trailingColumn: {
        alignItems: 'flex-end'
    },
    node: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing[6]
    },
    empty: {
        paddingVertical: theme.spacing[24],
        paddingHorizontal: theme.spacing[16]
    }
}));
