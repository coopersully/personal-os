import { colorRoles, radius, size, spacing } from "@personal-os/design-tokens/native";
import { useColorScheme } from "react-native";
import { useOptionalAuth } from "./features/auth/context";
import { workspacePalette } from "./navigation/workspace-palette";

// Spacing, radii and colors come from the shared design tokens; see docs/design/system.md.
export { radius, spacing };
export const touchTarget = size.touchTarget;

const fill = colorRoles.light;
const common = {
  mail: fill.workspaceFillMail,
  tasks: fill.workspaceFillTasks,
  calendar: fill.workspaceFillCalendar,
  finances: fill.workspaceFillFinances,
  // Text on a solid workspace fill. Native-only: the web theme forbids pure white.
  white: "#ffffff",
};
export function useTheme() {
  const system = useColorScheme();
  const choice = useOptionalAuth()?.state.user?.theme ?? "system";
  const dark = choice === "system" ? system === "dark" : choice === "dark";
  // Theme preference is resolved here; the generated tokens only hold both themes' values.
  const roles = colorRoles[dark ? "dark" : "light"];
  return {
    ...common,
    dark,
    canvas: roles.canvas,
    surface: roles.surface,
    ink: roles.foreground,
    secondary: roles.foregroundSecondary,
    line: roles.separator,
    destructive: roles.destructive,
    warning: roles.warning,
    success: roles.success,
    information: roles.information,
  };
}
export const workspaces = [
  { id: "index", label: "today", icon: "today" },
  { id: "mail", label: "mail", icon: "mail" },
  { id: "tasks", label: "tasks", icon: "tasks" },
  { id: "calendar", label: "calendar", icon: "calendar" },
  { id: "finances", label: "finances", icon: "finances" },
] as const;

/** Shared workspace tint for navigation, with legible variants on dark material. */
export function workspaceColor(theme: ReturnType<typeof useTheme>, id: string) {
  const palette = workspacePalette[theme.dark ? "dark" : "light"];
  return id in palette ? palette[id as keyof typeof palette] : theme.ink;
}
