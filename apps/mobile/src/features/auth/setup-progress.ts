import type { CalendarAccount } from "@personal-os/api-client";
import type { AccountSetupStep, AccountSetupWorkspace, FinanceAccount } from "@personal-os/domain";

export type MobileSetupStep =
  | Exclude<AccountSetupStep, "google" | "icloud">
  | "accounts"
  | "verify_phone";

export function setupPath(
  selected: AccountSetupWorkspace[],
  emailVerified: boolean,
): MobileSetupStep[] {
  const providers = selected.includes("mail") || selected.includes("calendar");
  return [
    "welcome",
    "workspaces",
    ...((providers || selected.includes("finances")) && !emailVerified
      ? ["verify_email" as const]
      : []),
    ...(providers ? (["accounts"] as const) : []),
    ...(selected.includes("finances") ? ["finances" as const] : []),
    "ready",
    "verify_phone",
  ];
}

export function nextRequiredStep<T extends MobileSetupStep>(steps: T[], done: Record<T, boolean>) {
  return steps.find((step) => step !== "verify_phone" && !done[step]);
}

export function providerServices(
  account: Pick<CalendarAccount, "calendarEnabled" | "mailEnabled" | "capabilities">,
) {
  const enabled = (["mail", "calendar"] as const).filter((service) =>
    service === "mail" ? account.mailEnabled : account.calendarEnabled,
  );
  return enabled.map((service) => {
    const capability = account.capabilities?.[service];
    const verified = capability?.health.state === "ready" && !!capability.lastSyncedAt;
    const state =
      !capability || (capability.health.state === "ready" && !verified)
        ? "awaiting first sync"
        : capability.health.state.replaceAll("_", " ");
    return { verified, label: `${service === "mail" ? "Mail" : "Calendar"} · ${state}` };
  });
}
export function mailCalendarReady(
  accounts: Pick<CalendarAccount, "health" | "calendarEnabled" | "mailEnabled" | "capabilities">[],
  selected: AccountSetupWorkspace[],
) {
  return (
    accounts.length > 0 &&
    (!selected.includes("mail") || accounts.some((a) => a.mailEnabled)) &&
    (!selected.includes("calendar") || accounts.some((a) => a.calendarEnabled)) &&
    accounts.every((a) => {
      const services = providerServices(a);
      return a.health.state === "ready" && services.length > 0 && services.every((s) => s.verified);
    })
  );
}

export function bankStatus(
  account: Pick<FinanceAccount, "status" | "synchronization" | "lastSyncedAt">,
) {
  if (account.status === "needs_reauth") return { verified: false, label: "Reconnect needed" };
  if (account.synchronization.state !== "current")
    return { verified: false, label: account.synchronization.state };
  if (account.status === "connected" && account.lastSyncedAt)
    return {
      verified: true,
      label: `Last synced ${new Date(account.lastSyncedAt).toLocaleDateString()}`,
    };
  return { verified: false, label: "Awaiting first sync" };
}

export function emailLocked(step: MobileSetupStep, verified: boolean) {
  return !verified && (step === "accounts" || step === "finances");
}
