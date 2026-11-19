import type { FinanceAccount } from "@personal-os/domain";
import { useEffect, useState } from "react";
import { financeLabel } from "./presentation";

export function relativeAccountUpdate(value: string | null, now = Date.now()) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not synced";
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

export function useAccountClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function accountHealth(
  account: Pick<FinanceAccount, "status" | "synchronization" | "lastSyncedAt">,
): {
  label: string;
  tone?: "attention" | "incorrect";
} {
  if (account.status === "manual") return { label: "Manual" };
  if (account.status === "needs_reauth") return { label: "Reconnect needed", tone: "incorrect" };
  const state = account.synchronization?.state;
  if (state === "blocked") return { label: "Sync blocked", tone: "incorrect" };
  if (state === "retrying") return { label: "Retrying sync", tone: "attention" };
  if (state === "stale") return { label: "Needs update", tone: "attention" };
  if (!account.lastSyncedAt || !Number.isFinite(Date.parse(account.lastSyncedAt)))
    return { label: "Not synced", tone: "attention" };
  return { label: financeLabel(account.status) };
}
