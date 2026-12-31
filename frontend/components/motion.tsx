/**
 * The few movements used in the app: cards that rise from below, amounts that count up
 * and bars that fill. All of them stand still when the phone is set to reduce motion.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleProp, Text, TextProps, useWindowDimensions, ViewStyle } from 'react-native';

export const NATIVE = Platform.OS !== 'web';
export const easeOut = Easing.bezier(0.16, 1, 0.3, 1);

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled()
  .then((on) => {
    reduceMotion = on;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => {
  reduceMotion = on;
});
export const motionReduced = () => reduceMotion;

/** Slides its content up into place. `order` staggers neighbours; `enabled` false shows it at once. */
export function Rise({
  children,
  order = 0,
  enabled = true,
  from,
  style,
}: {
  children: React.ReactNode;
  order?: number;
  enabled?: boolean;
  from?: number; // how far below it starts; the whole screen when left out
  style?: StyleProp<ViewStyle>;
}) {
  const { height } = useWindowDimensions();
  const moving = useRef(enabled && !reduceMotion).current;
  const progress = useRef(new Animated.Value(moving ? 0 : 1)).current;

  useEffect(() => {
    if (!moving) return;
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 900,
      delay: 40 + order * 80,
      easing: easeOut,
      useNativeDriver: NATIVE,
    });
    animation.start();
    return () => animation.stop();
  }, []);

  if (!moving) return <Animated.View style={style}>{children}</Animated.View>;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [from ?? height, 0] });
  return <Animated.View style={[style, { transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/** An amount that counts up when it first appears and moves to a new value when it changes. */
export function CountUp({ value, format, enabled = true, ...props }: { value: number; format: (n: number) => string; enabled?: boolean } & TextProps) {
  const [shown, setShown] = useState(enabled && !reduceMotion ? 0 : value);
  const current = useRef(shown);

  useEffect(() => {
    const start = current.current;
    if (reduceMotion || start === value) {
      current.current = value;
      setShown(value);
      return;
    }
    let frame = 0;
    const began = Date.now();
    const step = () => {
      const k = Math.min(1, (Date.now() - began) / 900);
      const next = k === 1 ? value : start + (value - start) * (1 - Math.pow(1 - k, 4));
      current.current = next;
      setShown(next);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <Text {...props} accessibilityLabel={format(value)}>
      {format(shown)}
    </Text>
  );
}

/** Bar width from 0 to its share, as a percentage string for `width`. */
export function useFill(share: number) {
  const fill = useRef(new Animated.Value(reduceMotion ? share : 0)).current;
  useEffect(() => {
    if (reduceMotion) {
      fill.setValue(share);
      return;
    }
    // Width can't be animated on the native side
    const animation = Animated.timing(fill, { toValue: share, duration: 900, delay: 200, easing: easeOut, useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [share]);
  return fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
}
