import { useRef } from "react";
import { type GestureResponderEvent, Platform } from "react-native";

/** How far a finger may slide along a row and still mean a tap. */
const slack = 10;

type Press = ((event: GestureResponderEvent) => void) | null | undefined;

/**
 * A row fills the screen's width, so a sideways swipe starts and ends on it. Spread this on the
 * row's Pressable and that swipe is not a tap. A browser scrolls and selects by other means, and a
 * keyboard press there has no place at all.
 */
export function useSteadyPress(onPress: Press, onPressIn?: Press) {
  const start = useRef<number | null>(null);
  if (!onPress || Platform.OS === "web")
    return { onPress: onPress ?? undefined, onPressIn: onPressIn ?? undefined };
  return {
    onPressIn: (event: GestureResponderEvent) => {
      start.current = event.nativeEvent?.pageX ?? null;
      onPressIn?.(event);
    },
    onPress: (event: GestureResponderEvent) => {
      const from = start.current;
      start.current = null;
      // VoiceOver presses without a finger, so without a place.
      const to = event?.nativeEvent?.pageX;
      if (from !== null && to !== undefined && Math.abs(to - from) > slack) return;
      onPress(event);
    },
  };
}
