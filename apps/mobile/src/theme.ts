import { createContext, useContext } from "react";
import { useColorScheme } from "react-native";
import { useOptionalAuth } from "./features/auth/context";
import { workspacePalette } from "./navigation/workspace-palette";

// Native points mirror the documented 4-unit rhythm and 12px base radius.
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, page: 20, xl: 24, xxl: 32 } as const;
export const radius = { sm: 4, md: 6, control: 8, menu: 12, panel: 16 } as const;
export const touchTarget = 44;

const common = {
  mail: "#d4005a",
  tasks: "#7928ff",
  calendar: "#005be6",
  finances: "#007f3d",
  white: "#ffffff",
};
function nativeColors(dark: boolean) {
  return {
    ...common,
    dark,
    canvas: dark ? "#18181b" : "#faf9f7",
    surface: dark ? "#27272b" : "#efeeeb",
    ink: dark ? "#fafafa" : "#202024",
    secondary: dark ? "#b4b4bd" : "#626268",
    line: dark ? "#3b3b40" : "#dad8d3",
    destructive: dark ? "#ff8190" : "#ba2944",
    warning: dark ? "#efbe6a" : "#89501b",
    success: dark ? "#71d5a0" : "#23784f",
    information: dark ? "#78aaff" : "#235ec5",
  };
}
/** Scoped appearance for embedded native surfaces. Account appearance owns the app default. */
export const ThemeOverride = createContext<Partial<ReturnType<typeof nativeColors>> | null>(null);

export function useTheme() {
  const system = useColorScheme();
  const choice = useOptionalAuth()?.state.user?.theme ?? "system";
  const override = useContext(ThemeOverride);
  const dark = override?.dark ?? (choice === "system" ? system === "dark" : choice === "dark");
  return { ...nativeColors(dark), ...override };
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
