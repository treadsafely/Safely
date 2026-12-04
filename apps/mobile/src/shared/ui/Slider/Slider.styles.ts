import { StyleSheet } from 'react-native-unistyles';

const TRACK_HEIGHT = 4;

export const styles = StyleSheet.create(theme => ({
    container: {
        height: 32,
        justifyContent: 'center',
        variants: {
            disabled: {
                true: {
                    opacity: 0.64
                }
            }
        }
    },
    track: {
        height: TRACK_HEIGHT,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.background.tertiary,
        overflow: 'hidden'
    },
    fill: {
        height: TRACK_HEIGHT,
        backgroundColor: theme.colors.accent.accent
    },
    thumb: (size: number) => ({
        position: 'absolute',
        left: 0,
        width: size,
        height: size,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.other.constant.white,
        shadowColor: theme.colors.other.constant.black,
        shadowOpacity: 0.2,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 2 },
        elevation: 3
    })
}));
