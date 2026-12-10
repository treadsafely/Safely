import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create((theme, rt) => ({
    content: {
        paddingHorizontal: theme.spacing[8],
        paddingBottom: theme.spacing[24]
    },
    titleBox: {
        gap: theme.spacing[4],
        paddingVertical: theme.spacing[16],
        paddingHorizontal: theme.spacing[24]
    },
    group: {
        marginBottom: 0
    },
    footer: {
        padding: theme.spacing[12],
        paddingBottom: rt.insets.bottom + theme.spacing[12],
        backgroundColor: theme.colors.background.primary
    }
}));
