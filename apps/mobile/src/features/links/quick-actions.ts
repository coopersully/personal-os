import type { Href } from "expo-router";

/**
 * Where each shortcut on the Home Screen icon opens. The names and symbols the person sees are in
 * app.json (`UIApplicationShortcutItems`), because iOS shows them before nohmi has ever run.
 */
export const quickActions: Readonly<Record<string, Href>> = {
  task: "/task-new",
  event: "/calendar-event-edit",
  mail: "/mail/compose",
  ask: "/agent-chat",
};

/** Only the iPhone app has shortcuts on its icon. */
export function useQuickActions() {}
