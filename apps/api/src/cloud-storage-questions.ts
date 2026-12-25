import type { cloudStorageAnswers } from "@personal-os/database";
import {
  CLOUD_UNDO_DAYS,
  type CloudAccount,
  type CloudChange,
  type CloudQuestion,
  cloudDate,
  cloudFillsSoon,
  cloudProviderNames,
  formatStorage,
} from "@personal-os/domain";

type Answer = Pick<typeof cloudStorageAnswers.$inferSelect, "accountId" | "costCents" | "kind">;
type Reading = { day: string; usedBytes: number };

const DAY = 86_400_000;
/** How long a paid plan sits still before nohmi asks about it. */
const QUIET_DAYS = 180;
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
const dollars = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);

/** The day an unused account last changed, or null while it is in use or too new to tell. */
function quietSince(account: CloudAccount, history: Reading[], today: string): string | null {
  if (account.lastChangedOn)
    return daysBetween(account.lastChangedOn, today) >= QUIET_DAYS ? account.lastChangedOn : null;
  const first = history[0];
  if (!first || daysBetween(first.day, today) < QUIET_DAYS) return null;
  return history.every(({ usedBytes }) => usedBytes === first.usedBytes) ? first.day : null;
}

/** What nohmi has to ask about someone's storage: at most one question for each account. */
export function cloudQuestions({
  accounts,
  answers,
  changes,
  historyOf,
  today,
}: {
  accounts: readonly CloudAccount[];
  changes: readonly CloudChange[];
  answers: readonly Answer[];
  historyOf: (id: string) => Reading[];
  today: string;
}): CloudQuestion[] {
  return accounts.flatMap((account): CloudQuestion[] => {
    const { cost, id, label, outlook, provider, usedBytes } = account;
    // Someone is waiting for this one, so it comes before anything nohmi noticed itself.
    const asked = changes.find((change) => change.accountId === id && change.status === "asked");
    if (asked) {
      const [first] = asked.files;
      const what = asked.files.length === 1 && first ? first.name : `${asked.files.length} files`;
      return [
        {
          accountId: id,
          kind: "clean_up",
          provider,
          title: `Put ${what} in the trash?`,
          reason: `${asked.askedBy ?? "An agent"}: “${asked.reason}” It frees ${formatStorage(asked.bytes)}, and you can undo it for ${CLOUD_UNDO_DAYS} days.`,
          yesLabel: "Put in the trash",
          noLabel: "Keep",
          url: null,
          batchId: asked.id,
        },
      ];
    }
    const answered = (kind: CloudQuestion["kind"]) =>
      answers.find((answer) => answer.accountId === id && answer.kind === kind);
    const trash = account.parts.find(({ kind }) => kind === "trash")?.bytes ?? 0;
    if (
      provider === "google" &&
      cloudFillsSoon(account, today) &&
      trash >= (account.totalBytes ?? 0) / 100 &&
      !answered("empty_trash")
    ) {
      const url = new URL("https://drive.google.com/drive/trash");
      if (label) url.searchParams.set("authuser", label);
      return [
        {
          accountId: id,
          kind: "empty_trash",
          provider,
          title: `Empty ${formatStorage(trash)} of trash?`,
          reason: `${
            outlook.fillsOn ? `Google fills up ${cloudDate(outlook.fillsOn)}` : "Google is full"
          }, and files you already deleted still take up room.`,
          yesLabel: "Open the trash",
          noLabel: "Leave it",
          url: url.href,
          batchId: null,
        },
      ];
    }
    // Leaving Google or iCloud also takes mail, photos and backups along, so only Dropbox is asked.
    if (provider !== "dropbox" || !cost || usedBytes === null) return [];
    const since = quietSince(account, historyOf(id), today);
    const roomier = accounts.find(
      (other) => other.id !== id && (other.freeBytes ?? 0) * 0.8 >= usedBytes,
    );
    const kept = answered("stop_paying");
    if (!since || !roomier || (kept && kept.costCents === cost.amountCents)) return [];
    const price = `${dollars(cost.amountCents, cost.currency)} a ${cost.cadence === "monthly" ? "month" : "year"}`;
    return [
      {
        accountId: id,
        kind: "stop_paying",
        provider,
        title: "Stop paying for Dropbox?",
        reason: `${price} for ${formatStorage(usedBytes)}, and nothing new since ${cloudDate(since)}. It all fits in ${cloudProviderNames[roomier.provider]}. Copy your files there before you cancel.`,
        yesLabel: "Open Dropbox",
        noLabel: "Keep it",
        url: "https://www.dropbox.com/account/plan",
        batchId: null,
      },
    ];
  });
}
