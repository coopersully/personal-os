import { Navigator, Slot } from "expo-router";

/** Keeps a nested navigator registered while the shell draws the frame around it. */
export function WebLeafLayout() {
  return (
    <Navigator>
      <Slot />
    </Navigator>
  );
}
