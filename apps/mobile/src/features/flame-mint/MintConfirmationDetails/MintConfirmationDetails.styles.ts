import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    list: {
        gap: theme.spacing[2],
        paddingHorizontal: theme.spacing[8],
        paddingTop: theme.spacing[8]
    },
    group: {
        marginBottom: 0
    },
    node: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing[6]
    }
}));
