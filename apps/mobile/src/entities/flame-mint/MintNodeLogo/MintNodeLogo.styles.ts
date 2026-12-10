import Color from 'color';
import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    container: (size: number) => ({
        width: size,
        height: size,
        borderRadius: theme.radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: new Color(theme.colors.wallet.orange).alpha(0.16).toString()
    }),
    initial: (size: number) => ({
        fontSize: size * 0.5,
        lineHeight: size * 0.62
    })
}));
