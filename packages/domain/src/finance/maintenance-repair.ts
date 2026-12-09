import type { WorkspaceBlocker } from "../maintenance.js";

/** Who can clear what is holding Finance upkeep back. */
export type FinanceRepairOwner = "you" | "nohmi" | "operator";

export type FinanceBlockedRunRepair = {
  owner: FinanceRepairOwner;
  title: string;
  summary: string;
};

const ownerFor = (blocker: WorkspaceBlocker): FinanceRepairOwner => {
  if (blocker.recovery === "reconnect") return "you";
  if (blocker.recovery === "operator") return "operator";
  if (blocker.recovery === "retry" || blocker.recovery === "wait") return "nohmi";
  // Legacy effects and other decisions name a page for the person.
  return "you";
};

const ownerRank: Record<FinanceRepairOwner, number> = { you: 0, operator: 1, nohmi: 2 };

/**
 * The one repair a blocked maintenance run asks for, in plain words. A run never ends blocked
 * without saying who can clear it and how; the most actionable blocker leads.
 */
export function financeBlockedRunRepair(
  blockers: readonly WorkspaceBlocker[],
): FinanceBlockedRunRepair {
  const ranked = blockers.toSorted(
    (a, b) => ownerRank[ownerFor(a)] - ownerRank[ownerFor(b)] || a.code.localeCompare(b.code),
  );
  const first = ranked[0];
  if (!first)
    return {
      owner: "nohmi",
      title: "Finance upkeep paused",
      summary: "nohmi paused upkeep and will try again on its next run.",
    };
  const owner = ownerFor(first);
  const others = ranked.length - 1;
  const action =
    owner === "you"
      ? first.recovery === "reconnect"
        ? "Reconnect the bank in Accounts so nohmi can keep your books."
        : (first.recovery ?? "Open Finances to clear it.")
      : owner === "operator"
        ? "This needs a fix on nohmi's side; nothing is lost while it waits."
        : "nohmi will retry on its own.";
  return {
    owner,
    title: owner === "you" ? "Finance upkeep needs you" : "Finance upkeep paused",
    summary: [
      first.message,
      action,
      others > 0 ? `${others} more ${others === 1 ? "thing is" : "things are"} waiting too.` : null,
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 1_000),
  };
}
