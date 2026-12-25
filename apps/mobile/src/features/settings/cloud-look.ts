import {
  type CloudAccount,
  type CloudChange,
  type CloudCost,
  type CloudReach,
  cloudDate,
  cloudFillsSoon,
  cloudFullConsequence,
  cloudProviderNames,
  formatStorage,
} from "@personal-os/domain";
import { computerPalettes, storageHill } from "./computers-look";

export type CloudTone = keyof typeof computerPalettes;
export const cloudPalettes = computerPalettes;

/** The sky behind an account: night when it is fine, amber when it fills up, gray when unread. */
export const cloudTone = (account: CloudAccount, today: string): CloudTone =>
  account.status === "reconnect" ? "fog" : cloudFillsSoon(account, today) ? "tight" : "okay";

/** "Google", or its address where someone has two of them. */
export const cloudName = (account: CloudAccount, all: readonly CloudAccount[]) =>
  account.label &&
  all.some(({ id, provider }) => id !== account.id && provider === account.provider)
    ? account.label
    : cloudProviderNames[account.provider];

/** How full it is, from 0 to 1. Something stored always shows. */
export const cloudShare = ({ usedBytes, totalBytes }: CloudAccount) =>
  usedBytes && totalBytes ? Math.min(1, Math.max(0.03, usedBytes / totalBytes)) : 0;

/** What the drawing says under each name. */
export const cloudRoomLine = ({ freeBytes, status, usedBytes }: CloudAccount) =>
  status === "reconnect"
    ? "Signed out"
    : freeBytes !== null
      ? `${formatStorage(freeBytes)} free`
      : usedBytes !== null
        ? `${formatStorage(usedBytes)} used`
        : "Reading it";

const partNames: Record<
  CloudAccount["provider"],
  Record<CloudAccount["parts"][number]["kind"], string>
> = {
  google: { drive: "Drive", other: "Gmail and Photos", trash: "Trash" },
  icloud: { drive: "iCloud Drive", other: "Everything else", trash: "Trash" },
  dropbox: { drive: "Files", other: "Shared with you", trash: "Trash" },
};
export const cloudPartName = (
  { provider }: CloudAccount,
  { kind }: CloudAccount["parts"][number],
  alone = false,
) =>
  // Until iCloud Drive is measured, all of it is one number.
  provider === "icloud" && kind === "other" && alone
    ? "Everything in iCloud"
    : partNames[provider][kind];

/** The line under an account's name in the list. */
export function cloudLine(account: CloudAccount, today: string) {
  const { lastChangedOn, outlook, provider, readBy, status } = account;
  if (status === "waiting")
    return provider === "icloud" ? "Waiting for your Mac to read it" : "Reading it";
  if (status === "reconnect") return "Sign in again";
  if (status === "unreachable") return "Didn’t answer. nohmi keeps trying";
  if (outlook.fillsOn) return `Fills up ${cloudDate(outlook.fillsOn)}`;
  if (lastChangedOn && Date.parse(today) - Date.parse(lastChangedOn) > 60 * 86_400_000)
    return `Nothing new since ${cloudDate(lastChangedOn)}`;
  if (provider === "icloud") return readBy ? `Read by ${readBy}` : "Read by your Mac";
  return account.label ?? (provider === "google" ? "Drive, Gmail and Photos" : "Files");
}

export function cloudPrice({ amountCents, currency }: CloudCost) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amountCents / 100);
}
export const cloudPriceLong = (cost: CloudCost) =>
  `${cloudPrice(cost)} a ${cost.cadence === "monthly" ? "month" : "year"}`;

/** Keeps the day beside its month, in a title big enough to wrap. */
export const wholeDate = (title: string) => title.replace(/ (\d+)$/, "\u00a0$1");

/** Where a file is, as people read it: "Taxes/2026". */
export const folderOf = (path: string) =>
  path.slice(1, Math.max(1, path.lastIndexOf("/"))) || "The top folder";

/** One account in a sentence, and the line under it. */
export function cloudSentence(account: CloudAccount, today: string, name: string) {
  const { freeBytes, outlook, provider, status, totalBytes, usedBytes } = account;
  const then = cloudFullConsequence[provider];
  if (status === "waiting")
    return {
      title: `Reading ${name}`,
      detail:
        provider === "icloud"
          ? "Your Mac reads it within an hour of being awake."
          : "This takes a minute.",
    };
  if (status === "reconnect")
    return { title: "Sign in again", detail: "nohmi can’t see how full it is until you do." };
  if (outlook.state === "full")
    return {
      title: `${name} is full`,
      detail: then.replace("Then ", "").replace(/^./, (first) => first.toUpperCase()),
    };
  if (outlook.fillsOn && cloudFillsSoon(account, today))
    return { title: `${name} fills up ${cloudDate(outlook.fillsOn)}`, detail: then };
  if (freeBytes === null || totalBytes === null)
    return {
      title: `${formatStorage(usedBytes ?? 0)} used`,
      detail: "This plan has no set limit.",
    };
  return {
    title: `${formatStorage(freeBytes)} free`,
    detail: outlook.fillsOn
      ? `At this pace it fills up ${cloudDate(outlook.fillsOn)}.`
      : outlook.state === "roomy"
        ? "Room for more than a year."
        : `Of ${formatStorage(totalBytes)}.`,
  };
}

/** Thirty days of what is stored against the plan, drawn the way Devices draws a disk. */
export const cloudHill = (
  { freeBytes, history, outlook, totalBytes, usedBytes }: CloudAccount,
  today: string,
  size: { width: number; height: number },
) =>
  totalBytes === null || usedBytes === null
    ? null
    : storageHill(
        history.map((entry) => ({ ...entry, totalBytes })),
        {
          usedBytes,
          totalBytes,
          freeBytes: freeBytes ?? 0,
          fullOn: outlook.fillsOn,
          low: false,
          lasting: outlook.state === "roomy",
          tightOn: null,
        },
        today,
        size,
      );

/** The sign-in that gives an account what it has now. */
export const cloudReachOf = ({ detail, grantedAccess }: CloudAccount): CloudReach =>
  grantedAccess === "off" ? detail : grantedAccess;

/** Who asked for a change and why, or that nothing came of it. */
export const changeLine = ({ askedBy, reason, status }: CloudChange) =>
  status === "failed"
    ? "Nothing happened to the files"
    : `${askedBy ?? "You"}: ${reason.replace(/\.$/, "")}`;
