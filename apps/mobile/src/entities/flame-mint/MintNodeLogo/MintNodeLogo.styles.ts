import Color from 'color';
import { StyleSheet } from 'react-native-unistyles';

import type { MintNodeColor } from '../types';

export const styles = StyleSheet.create(theme => ({
    container: (color: MintNodeColor, size: number) => ({
        width: size,
        height: size,
        borderRadius: theme.radius.md,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: new Color(theme.colors.wallet[color]).alpha(0.16).toString()
    }),
    emoji: (size: number) => ({
        fontSize: size * 0.5,
        lineHeight: size * 0.62
    })
}));
