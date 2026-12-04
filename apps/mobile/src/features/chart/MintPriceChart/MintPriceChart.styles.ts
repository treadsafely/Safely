import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: {
        backgroundColor: theme.colors.background.secondary,
        marginHorizontal: theme.spacing[8],
        borderRadius: theme.radius.md,
        overflow: 'hidden'
    },
    header: {
        paddingTop: theme.spacing[12],
        paddingHorizontal: theme.spacing[16],
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-end'
    }
}));
