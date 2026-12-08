import { router, usePathname } from "expo-router";
import { Platform, View } from "react-native";
import { useTheme, workspaceColor } from "../theme";
import { GlassButton, glassButtonSize } from "./glass-button";
import type { IconName } from "./icons";

/**
 * Where a workspace's round floating buttons sit. They match the round chat button UIKit draws at
 * the end of a workspace's tab bar: the same glass, size and inset from the screen's corner. A
 * button sits as low as it can, in that corner, unless the page has a tab bar; then it stacks
 * directly above the bar's round button.
 */
export const floatingDock = { edge: 20, gap: 12 } as const;
const raised = floatingDock.edge + glassButtonSize.dock + floatingDock.gap;

export function WorkspaceFloatingButton({
  label,
  hint,
  icon,
  tint,
  aboveTabBar = false,
  disabled = false,
  onPress,
}: {
  label: string;
  hint?: string;
  icon: IconName;
  tint: string;
  /** The page has a native tab bar under it (iOS), so the button rises above the bar. */
  aboveTabBar?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const lifted = aboveTabBar && Platform.OS === "ios";
  return (
    <View
      pointerEvents="box-none"
      accessibilityHint={hint}
      style={{
        position: "absolute",
        right: floatingDock.edge,
        bottom: lifted ? raised : floatingDock.edge,
      }}
    >
      <GlassButton
        size="dock"
        label={label}
        icon={icon}
        tint={tint}
        disabled={disabled}
        onPress={onPress}
      />
    </View>
  );
}

/**
 * The workspace corner button: Today opens agent chat, Tasks captures a task, list or project.
 * Calendar and Mail have none until they can create; Finance pages place their own.
 */
export function WorkspaceAddButton({
  browserOwnsTaskCapture = false,
}: {
  browserOwnsTaskCapture?: boolean;
} = {}) {
  const [, owner, page] = usePathname().split("/");
  const theme = useTheme();
  if (!owner)
    return (
      <WorkspaceFloatingButton
        label="Agent chat"
        hint="Talk with your agent"
        icon="comment"
        tint={theme.ink}
        onPress={() => router.navigate("/agent-chat")}
      />
    );
  const container =
    owner === "tasks" && (page === "lists" || page === "projects")
      ? page === "lists"
        ? "list"
        : "project"
      : null;
  // The browser task workspace owns capture in its active list or directory.
  if (browserOwnsTaskCapture && owner === "tasks" && !page) return null;
  if (owner === "tasks" && page === "views") return null;
  if (owner !== "tasks") return null;
  return (
    <WorkspaceFloatingButton
      label={container ? `Add ${container}` : "Add task"}
      hint={container ? `Create a ${container}` : "Create a task or reminder"}
      icon="add"
      tint={workspaceColor(theme, owner)}
      aboveTabBar
      onPress={() =>
        router.push(
          container
            ? { pathname: "/task-container", params: { kind: container } }
            : { pathname: "/task-editor", params: { kind: "task" } },
        )
      }
    />
  );
}
