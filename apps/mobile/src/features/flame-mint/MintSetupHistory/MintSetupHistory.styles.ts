import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: {
        paddingHorizontal: theme.spacing[8],
        paddingTop: theme.spacing[8]
    },
    dateTitle: {
        paddingHorizontal: theme.spacing[8],
        paddingTop: theme.spacing[12],
        paddingBottom: 10
    },
    item: {
        borderRadius: theme.radius.md,
        overflow: 'hidden'
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        gap: theme.spacing[6]
    }
}));
