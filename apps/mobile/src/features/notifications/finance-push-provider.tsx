import type { PropsWithChildren } from "react";
export function FinancePushProvider({ children }: PropsWithChildren) {
  return children;
}
export function FinancePushSettings() {
  return null;
}

export function MailPushSettings() {
  return null;
}
export function OwnAlertSettings() {
  return null;
}

/** Push is iPhone-only; elsewhere there is nothing to offer. */
export function useFinancePush(): {
  enabled: boolean;
  pending: boolean;
  mailEnabled: boolean;
  change: (enabled: boolean, channel?: "finance" | "mail") => void;
} | null {
  return null;
}
