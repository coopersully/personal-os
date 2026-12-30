import type { PropsWithChildren } from "react";
export function NotificationProvider({ children }: PropsWithChildren) {
  return children;
}
export function NotificationSettings() {
  return null;
}

/** Due alerts are scheduled by iOS; elsewhere there is nothing to offer. */
export function useDueAlerts(): {
  enabled: boolean;
  pending: boolean;
  setEnabled: (enabled: boolean) => void;
} | null {
  return null;
}
