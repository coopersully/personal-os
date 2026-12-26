import type { ComponentProps } from "react";
import { Pressable, type PressableStateCallbackType } from "react-native";
import { useHoldMenu } from "./hold-menu";
import type { RowAction } from "./row-action-button";
import { useSteadyPress } from "./steady-press";

/** A row or card of its own shape that opens the shared menu when it is held or right-clicked. */
export function HoldPressable({
  hold,
  name,
  style,
  ...press
}: Omit<ComponentProps<typeof Pressable>, "onLongPress" | "style"> & {
  hold: readonly RowAction[] | undefined;
  /** What the menu acts on, for VoiceOver. */
  name: string;
  style: (
    state: PressableStateCallbackType,
  ) => ReturnType<
    Extract<ComponentProps<typeof Pressable>["style"], (...args: never[]) => unknown>
  >;
}) {
  const { props, menu, held } = useHoldMenu(name, hold);
  const steady = useSteadyPress(press.onPress, press.onPressIn);
  return (
    <>
      <Pressable
        {...press}
        {...steady}
        {...props}
        style={(state) => style({ ...state, pressed: state.pressed || held })}
      />
      {menu}
    </>
  );
}
