import type { CalendarAccount } from "@personal-os/api-client";
import type { AccountSetupWorkspace, FinanceAccount, User } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useAuth } from "../auth/context";
import type { Arrival } from "./art";
import { type RemindersCopy, useRemindersCopy } from "./reminders";

export const setupSourcesKey = (owner: string) => ["setup", owner, "connectors"] as const;

const count = (total: number, one: string, many = `${one}s`) =>
  `${total} ${total === 1 ? one : many}`;

export const toDos = (total: number) => (total ? count(total, "to-do") : "No open to-dos");

/** Everything setup can bring in, read from the account and never assumed. */
export function useSources(user: User, kept: readonly AccountSetupWorkspace[]) {
  const { session } = useAuth();
  const online = kept.includes("mail") || kept.includes("calendar");
  const money = kept.includes("finances");
  const connectors = useQuery({
    queryKey: setupSourcesKey(user.id),
    queryFn: () => session.api().listConnectors(),
    enabled: online,
  });
  const banks = useQuery({
    queryKey: ["finances", user.id, "setup-accounts"],
    queryFn: async () => (await session.api().getFinanceOverview()).accounts,
    enabled: money,
  });
  // Google is approved in the browser, so coming back reads again.
  const reread = useRef(() => {});
  reread.current = () => {
    if (online) void connectors.refetch();
    if (money) void banks.refetch();
  };
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") reread.current();
    });
    return () => listener.remove();
  }, []);
  return { connectors, banks, reminders: useRemindersCopy() };
}
export type Sources = ReturnType<typeof useSources>;

const from = (accounts: readonly CalendarAccount[] | undefined, provider: string) =>
  accounts?.filter((account) => account.provider === provider) ?? [];
export const googleOf = (sources: Sources) => from(sources.connectors.data, "google");
export const icloudOf = (sources: Sources) => from(sources.connectors.data, "icloud");

/** An account that has synced once is up to date. Before that, its things are still coming. */
export const accountLine = (account: CalendarAccount) =>
  `${account.email ?? account.label}, ${account.lastSyncedAt ? "up to date" : "loading"}`;

export function remindersLine(copy: RemindersCopy) {
  switch (copy.status) {
    case "idle":
      return "Your open to-dos, from this iPhone";
    case "reading":
      return "Reading your reminders…";
    case "copying":
      return `${copy.done} of ${copy.total} copied`;
    case "copied":
      return `${toDos(copy.total)}${copy.total ? " in Tasks" : " to copy"}`;
    case "denied":
      return "Turn Reminders on for nohmi in iOS Settings";
    case "failed":
      return "Couldn’t finish. Try again and it carries on.";
  }
}

function synced(accounts: readonly CalendarAccount[], words: string) {
  if (!accounts.length) return null;
  return accounts.some((account) => !account.lastSyncedAt) ? "Loading" : words;
}

/** What each kept workspace has so far, in a word or two under its icon. */
export function arrivals(
  sources: Sources,
  kept: readonly AccountSetupWorkspace[],
): (Arrival & { has: boolean })[] {
  const accounts = sources.connectors.data ?? [];
  const copy = sources.reminders?.copy;
  const banks: readonly FinanceAccount[] = sources.banks.data ?? [];
  const notes: Record<AccountSetupWorkspace, string | null> = {
    mail: synced(
      accounts.filter((account) => account.mailEnabled),
      "Mail is in",
    ),
    calendar: synced(
      accounts.filter((account) => account.calendarEnabled),
      "Events are in",
    ),
    tasks: copy?.status === "copied" && copy.total ? toDos(copy.total) : null,
    finances: banks.length ? count(banks.length, "account") : null,
  };
  return kept.map((workspace) => ({
    workspace,
    note: notes[workspace],
    has: notes[workspace] !== null,
  }));
}
