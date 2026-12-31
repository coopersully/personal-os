import type { PropsWithChildren } from "react";
export function NotificationProvider({ children }: PropsWithChildren) {
  return children;
}
/** Alerts for due tasks are iPhone-only; elsewhere there is nothing to switch. */
export function useDueAlerts(): {
  enabled: boolean;
  pending: boolean;
  setEnabled: (value: boolean) => void;
} | null {
  return null;
}
export function NotificationSettings() {
  return null;
}
