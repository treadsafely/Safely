import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: {
        marginTop: theme.spacing[8],
        paddingHorizontal: theme.spacing[8]
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        justifyContent: 'space-between'
    },
    badge: {
        marginRight: theme.spacing[8],
        marginBottom: theme.spacing[8]
    },
    description: {
        paddingHorizontal: theme.spacing[8],
        paddingBottom: theme.spacing[12]
    },
    trailingColumn: {
        alignItems: 'flex-end'
    },
    nodeValue: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: theme.spacing[8]
    },
    actions: {
        flexDirection: 'row',
        gap: theme.spacing[8],
        marginTop: theme.spacing[12]
    },
    action: {
        flex: 1
    }
}));
