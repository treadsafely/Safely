import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create((theme, rt) => ({
    container: {
        flex: 1,
        paddingTop: theme.spacing[16]
    },
    titleBox: {
        alignItems: 'center',
        justifyContent: 'center'
    },
    logo: {
        padding: theme.spacing[12]
    },
    title: {
        paddingVertical: theme.spacing[16],
        paddingHorizontal: theme.spacing[32]
    },
    footer: {
        position: 'absolute',
        bottom: rt.insets.bottom,
        left: 0,
        right: 0,
        padding: theme.spacing[32]
    }
}));
