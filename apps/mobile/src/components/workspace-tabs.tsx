import { Stack } from "expo-router";
import { Animated, Platform } from "react-native";
import { regionMotion, useWorkspaceMotion } from "../navigation/workspace-motion";
import type { WorkspaceWithPages } from "../navigation/workspace-pages";

// Move the whole page on iPhone, including virtualized lists that don't use Screen.
// The dock and header stay outside the animated region.
export function WorkspaceTabs({ workspace: _workspace }: { workspace: WorkspaceWithPages }) {
  const motion = useWorkspaceMotion();
  const stack = <Stack screenOptions={{ headerShown: false, animation: "none" }} />;
  if (Platform.OS !== "ios" || !motion) return stack;
  return (
    <Animated.View style={[{ flex: 1 }, regionMotion(motion.pageProgress, 24, "x")]}>
      {stack}
    </Animated.View>
  );
}
