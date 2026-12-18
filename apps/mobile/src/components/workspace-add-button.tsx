import { router, usePathname } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme, workspaceColor } from "../theme";
import { GlassSurface } from "./glass-surface";
import { Icon } from "./icons";
import { captureGap, captureSize } from "./workspace-clearance";

/** Contextual capture for Tasks. Mail owns its own Compose action. */
export function WorkspaceAddButton({
  browserOwnsTaskCapture = false,
}: {
  browserOwnsTaskCapture?: boolean;
} = {}) {
  const [, owner, page] = usePathname().split("/");
  const container =
    owner === "tasks" && (page === "lists" || page === "projects")
      ? page === "lists"
        ? "list"
        : "project"
      : null;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // The browser task workspace owns capture in its active list or directory.
  if (browserOwnsTaskCapture && owner === "tasks" && !page) return null;
  if (owner === "tasks" && page === "views") return null;
  if (owner !== "tasks") return null;
  return (
    <GlassSurface style={[styles.floating, { bottom: insets.bottom + captureGap }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={container ? `Add ${container}` : "Add task"}
        accessibilityHint={container ? `Create a ${container}` : "Create a task or reminder"}
        onPress={() =>
          router.push(
            container
              ? { pathname: "/task-container", params: { kind: container } }
              : { pathname: "/task-editor", params: { kind: "task" } },
          )
        }
        style={styles.button}
      >
        <Icon name="add" size={27} color={workspaceColor(theme, owner)} />
      </Pressable>
    </GlassSurface>
  );
}
const styles = StyleSheet.create({
  floating: {
    position: "absolute",
    // Above the dock fade, below the workspace header.
    zIndex: 1,
    right: 20,
    width: captureSize,
    height: captureSize,
    borderRadius: captureSize / 2,
    overflow: "hidden",
  },
  button: { flex: 1, alignItems: "center", justifyContent: "center" },
});
