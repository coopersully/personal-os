import { colorRoles, radius, size, spacing } from "@personal-os/design-tokens/native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform, type TextStyle, useColorScheme } from "react-native";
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
  notes: fill.workspaceFillNotes,
  // Text on a solid workspace fill. Native-only: the web theme forbids pure white.
  white: "#ffffff",
};
export function useTheme() {
  // nohmi follows the system's light or dark setting; there is no in-app theme choice
  // (docs/design/brand-kit.md, Color). Paper is the light theme and Graphite the dark one.
  const dark = useColorScheme() === "dark";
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
    /** Primary action fill: monochrome ink, never a workspace color (foundations). */
    primary: roles.primary,
    onPrimary: roles.onPrimary,
    /** Overlay for a pressed or selected row on any surface. */
    pressed: withAlpha(roles.foreground, dark ? 0.07 : 0.04),
  };
}

/** A role color at reduced opacity, for state tints that must stay in the token palette. */
export function withAlpha(color: string, alpha: number) {
  const hex = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, "0");
  return `${color.slice(0, 7)}${hex}`;
}

/** One color laid over another at `amount`, as a solid color nothing shows through. */
export function mixed(under: string, over: string, amount: number) {
  const part = (color: string, at: number) => Number.parseInt(color.slice(at, at + 2), 16);
  return `#${[1, 3, 5]
    .map((at) =>
      Math.round(part(under, at) + (part(over, at) - part(under, at)) * amount)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/**
 * The one native type ramp, mirroring the iOS text styles so sizes match the platform and scale
 * with Dynamic Type. Screens pick a style by role instead of setting sizes inline.
 */
export const textStyle = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: "700" },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "700" },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: "600" },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: "600" },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: "600" },
  body: { fontSize: 17, lineHeight: 22 },
  callout: { fontSize: 16, lineHeight: 21 },
  subheadline: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
} as const satisfies Record<string, TextStyle>;

/** Digits that line up and don't shift as values update: times, dates, counts and money. */
export const tabular: TextStyle = { fontVariant: ["tabular-nums"] };

/** Shared timing in milliseconds; docs/design/loading-and-motion.md says when each one plays. */
export const motion = {
  feedback: 140,
  /** A mark that was just checked. */
  pop: 260,
  /** A card leaving to the side it was answered on. */
  leave: 180,
  /** One workspace fading in over another. */
  fade: 180,
  /** A page in the bar sliding in from its own side. */
  slide: 320,
  /** How long a load may take before anything says so, and the placeholder's own fade. */
  patience: 150,
  wait: 200,
  /** Content taking the place of its placeholder, and the wait between one block and the next. */
  arrive: 320,
  step: 30,
  /** The sky changing behind a drawing. */
  sky: 450,
  /** Setup going from one question to the next: the sheet, the headers and the n. */
  scene: 560,
  /** How long the word that the last decision is answered stays, before its room closes. */
  done: 900,
  /** A second tap this soon after a card came forward was meant for the card before it. */
  double: 250,
  /** A progress bar filling. */
  fill: 600,
  /** A drawing drawing itself. */
  draw: 1000,
} as const;

/** The system Reduce Motion setting, for components built on React Native `Animated`. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let live = true;
    AccessibilityInfo?.isReduceMotionEnabled?.()
      .then((value) => live && setReduce(value))
      .catch(() => undefined);
    const subscription = AccessibilityInfo?.addEventListener?.("reduceMotionChanged", (value) => {
      // A setting change supersedes an outstanding initial read.
      live = false;
      setReduce(value);
    });
    return () => {
      live = false;
      subscription?.remove();
    };
  }, []);
  return reduce;
}
export const workspaces = [
  { id: "index", label: "Today", icon: "today" },
  { id: "mail", label: "Mail", icon: "mail" },
  { id: "tasks", label: "Tasks", icon: "tasks" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
  { id: "finances", label: "Finances", icon: "finances" },
  { id: "notes", label: "Notes", icon: "note" },
] as const;

/** Shared workspace tint for navigation, with legible variants on dark material. */
export function workspaceColor(theme: ReturnType<typeof useTheme>, id: string) {
  const palette = workspacePalette[theme.dark ? "dark" : "light"];
  return id in palette ? palette[id as keyof typeof palette] : theme.ink;
}
