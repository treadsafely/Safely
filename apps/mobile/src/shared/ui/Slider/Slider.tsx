import { selectionAsync } from 'expo-haptics';
import { useEffect, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import { styles } from './Slider.styles';

const THUMB_SIZE = 20;
const THUMB_ACTIVE_SCALE = 1.2;

type SliderProps = {
    progress: number;
    onChange: (progress: number) => void;
    disabled?: boolean;
};

export const Slider = (props: SliderProps) => {
    const { progress, onChange, disabled = false } = props;
    const [trackWidth, setTrackWidth] = useState(0);
    const position = useSharedValue(0);
    const isDragging = useSharedValue(false);

    const usableWidth = Math.max(trackWidth - THUMB_SIZE, 0);

    useEffect(() => {
        if (!isDragging.value) {
            position.value = Math.min(Math.max(progress, 0), 1) * usableWidth;
        }
    }, [progress, usableWidth, position, isDragging]);

    const handleEdge = () => {
        void selectionAsync();
    };

    const moveTo = (x: number) => {
        'worklet';
        if (usableWidth === 0) return;
        const clamped = Math.min(Math.max(x - THUMB_SIZE / 2, 0), usableWidth);
        const reachedEdge =
            (clamped === 0 || clamped === usableWidth) && clamped !== position.value;
        position.value = clamped;
        runOnJS(onChange)(clamped / usableWidth);
        if (reachedEdge) runOnJS(handleEdge)();
    };

    const pan = Gesture.Pan()
        .enabled(!disabled)
        .minDistance(0)
        .onBegin(event => {
            isDragging.value = true;
            moveTo(event.x);
        })
        .onUpdate(event => {
            moveTo(event.x);
        })
        .onFinalize(() => {
            isDragging.value = false;
        });

    const fillStyle = useAnimatedStyle(() => ({
        width: position.value + THUMB_SIZE / 2
    }));

    const thumbStyle = useAnimatedStyle(() => ({
        transform: [
            { translateX: position.value },
            { scale: withTiming(isDragging.value ? THUMB_ACTIVE_SCALE : 1, { duration: 120 }) }
        ]
    }));

    const onLayout = (event: LayoutChangeEvent) => {
        setTrackWidth(event.nativeEvent.layout.width);
    };

    styles.useVariants({ disabled });

    return (
        <GestureDetector gesture={pan}>
            <View style={styles.container} onLayout={onLayout} hitSlop={8}>
                <View style={styles.track}>
                    <Animated.View style={[styles.fill, fillStyle]} />
                </View>
                <Animated.View style={[styles.thumb(THUMB_SIZE), thumbStyle]} />
            </View>
        </GestureDetector>
    );
};
