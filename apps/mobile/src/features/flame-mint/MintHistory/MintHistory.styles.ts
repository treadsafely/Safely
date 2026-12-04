import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: {
        marginTop: theme.spacing[16],
        paddingHorizontal: theme.spacing[8]
    },
    setupsLink: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: theme.spacing[4],
        paddingHorizontal: theme.spacing[8],
        paddingBottom: theme.spacing[8]
    },
    empty: {
        paddingVertical: theme.spacing[24],
        paddingHorizontal: theme.spacing[16]
    }
}));
