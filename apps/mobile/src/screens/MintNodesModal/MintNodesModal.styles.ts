import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    content: {
        paddingHorizontal: theme.spacing[8],
        paddingBottom: theme.spacing[24]
    },
    empty: {
        paddingVertical: theme.spacing[24],
        paddingHorizontal: theme.spacing[16]
    },
    hint: {
        paddingHorizontal: theme.spacing[16],
        paddingTop: theme.spacing[12]
    }
}));
