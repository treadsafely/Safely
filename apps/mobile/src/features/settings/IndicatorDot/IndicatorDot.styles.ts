import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    dot: {
        width: 8,
        height: 8,
        borderRadius: theme.radius.full,
        variants: {
            tone: {
                alert: {
                    backgroundColor: theme.colors.accent.red
                },
                warning: {
                    backgroundColor: theme.colors.accent.orange
                }
            }
        }
    }
}));
