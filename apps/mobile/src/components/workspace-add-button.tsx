import { router, usePathname } from "expo-router";
import { Platform, Pressable, StyleSheet } from "react-native";
import { useTheme, workspaceColor } from "../theme";
import { GlassSurface } from "./glass-surface";
import { Icon } from "./icons";

/** Contextual capture for Tasks. Calendar and Mail have no add button until they can create. */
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
  // The browser task workspace owns capture in its active list or directory.
  if (browserOwnsTaskCapture && owner === "tasks" && !page) return null;
  if (owner === "tasks" && page === "views") return null;
  if (owner !== "tasks") return null;
  return (
    <GlassSurface style={[styles.floating, Platform.OS === "ios" && { bottom: 96 }]}>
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
    right: 20,
    bottom: 16,
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
  },
  button: { flex: 1, alignItems: "center", justifyContent: "center" },
});
