import { StyleSheet } from 'react-native-unistyles';

export const styles = StyleSheet.create(theme => ({
    titleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexShrink: 1,
        gap: theme.spacing[4]
    },
    title: {
        flexShrink: 1
    },
    badge: {
        flexShrink: 0
    }
}));
