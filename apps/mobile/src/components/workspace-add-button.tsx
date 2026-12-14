import { router, usePathname } from "expo-router";
import { Platform, Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMobileChatAccess } from "../features/manager/chat-access";
import { useTheme, workspaceColor } from "../theme";
import { GlassSurface } from "./glass-surface";
import { Icon } from "./icons";

/** The floating workspace action opens chat on Today and creates records in Tasks. */
export function WorkspaceAddButton({
  browserOwnsTaskCapture = false,
}: {
  browserOwnsTaskCapture?: boolean;
} = {}) {
  const chat = useMobileChatAccess();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const today = pathname === "/" || pathname === "/today";
  const [, owner, page] = pathname.split("/");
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
  if (today && !chat.ready) return null;
  if (!today && owner !== "tasks") return null;
  return (
    <GlassSurface
      style={[
        styles.floating,
        Platform.OS === "ios" && { bottom: today ? insets.bottom + 16 : 96 },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={today ? "Open agent chat" : container ? `Add ${container}` : "Add task"}
        accessibilityHint={
          today ? undefined : container ? `Create a ${container}` : "Create a task or reminder"
        }
        onPress={() =>
          router.push(
            today
              ? "/agent-chat"
              : container
                ? { pathname: "/task-container", params: { kind: container } }
                : { pathname: "/task-editor", params: { kind: "task" } },
          )
        }
        style={styles.button}
      >
        {today ? (
          <Icon name="comment" color={theme.ink} size={26} />
        ) : (
          <Icon name="add" size={27} color={workspaceColor(theme, "tasks")} />
        )}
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
