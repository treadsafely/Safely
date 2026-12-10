import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    groupTitle: {
        paddingHorizontal: theme.spacing[8],
        paddingTop: theme.spacing[12],
        paddingBottom: 10
    },
    item: {
        borderRadius: theme.radius.md,
        overflow: 'hidden'
    },
    titleWithTimestamp: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing[4]
    },
    timestamp: {
        marginTop: theme.spacing[6],
        marginBottom: theme.spacing[2],
        fontSize: 12.5,
        lineHeight: 16
    },
    loadMore: {
        marginTop: theme.spacing[12]
    }
}));
