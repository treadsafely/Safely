import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: {
        flex: 1,
        justifyContent: 'center',
        gap: theme.spacing[24],
        paddingHorizontal: theme.spacing[24],
        paddingBottom: theme.spacing[48]
    },
    textBox: {
        gap: theme.spacing[8]
    }
}));
