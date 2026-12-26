import type { ComponentRef, Ref } from "react";
import { Pressable, type PressableProps } from "react-native";
import { useSteadyPress } from "./steady-press";

/** A Pressable as wide as the screen. A finger that slides sideways across it doesn't press it. */
export function RowPressable({
  onPress,
  onPressIn,
  ...rest
}: PressableProps & { ref?: Ref<ComponentRef<typeof Pressable>> | undefined }) {
  return <Pressable {...rest} {...useSteadyPress(onPress, onPressIn)} />;
}
