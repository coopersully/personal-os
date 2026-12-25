import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** Where someone keeps files. iCloud has no way in for other apps, so a Mac of theirs reads it. */
export const cloudProviderSchema = z.enum(["icloud", "google", "dropbox"]);
export type CloudProvider = z.infer<typeof cloudProviderSchema>;
export const cloudProviderNames: Record<CloudProvider, string> = {
  icloud: "iCloud",
  google: "Google",
  dropbox: "Dropbox",
};

/** `totals` reads how full an account is. `files` adds names, sizes and dates, never contents. */
export const cloudDetailSchema = z.enum(["totals", "files"]);
export type CloudDetail = z.infer<typeof cloudDetailSchema>;

/** The most any agent may do in one account, whatever its own access allows. */
export const cloudAgentAccessSchema = z.enum(["off", "read", "change"]);
export type CloudAgentAccess = z.infer<typeof cloudAgentAccessSchema>;

const bytesSchema = z.int().nonnegative();
const daySchema = z.iso.date();

/**
 * - `drive`: files the person put there.
 * - `other`: the rest of the plan. Providers give Gmail, Photos and backups only as a sum.
 * - `trash`: deleted files that still take up room.
 */
export const cloudPartSchema = z.object({
  kind: z.enum(["drive", "other", "trash"]),
  bytes: bytesSchema,
});
export type CloudPart = z.infer<typeof cloudPartSchema>;

export const cloudOutlookSchema = z.object({
  state: z.enum(["full", "filling", "roomy", "unknown"]),
  /** The day it fills at the current pace, when that is within a year. */
  fillsOn: daySchema.nullable(),
});
export type CloudOutlook = z.infer<typeof cloudOutlookSchema>;

export const cloudQuestionKindSchema = z.enum(["empty_trash", "stop_paying"]);
export type CloudQuestionKind = z.infer<typeof cloudQuestionKindSchema>;

export const cloudCostSchema = z.object({
  amountCents: z.int().positive(),
  currency: z.string().length(3),
  cadence: z.enum(["monthly", "yearly"]),
});
export type CloudCost = z.infer<typeof cloudCostSchema>;

export const cloudAccountSchema = z.object({
  id: idSchema,
  provider: cloudProviderSchema,
  /** The address the person signs in with, or null when the provider gives none. */
  label: z.string().nullable(),
  detail: cloudDetailSchema,
  agentAccess: cloudAgentAccessSchema,
  /** The most `agentAccess` can be before the person signs in again, or `off` where none can. */
  grantedAccess: cloudAgentAccessSchema,
  /**
   * - `waiting`: added, and nothing has been read yet.
   * - `reconnect`: the person has to sign in again before it can be read.
   * - `unreachable`: the last checks failed. nohmi keeps trying.
   */
  status: z.enum(["waiting", "ready", "reconnect", "unreachable"]),
  /** When the numbers below were read. */
  readAt: isoDateTimeSchema.nullable(),
  /** The Mac that read it, for iCloud. */
  readBy: z.string().nullable(),
  /** Null when the plan has no limit, or none is known. */
  totalBytes: bytesSchema.nullable(),
  /** True when nohmi worked the plan out from the space left and the person hasn't confirmed it. */
  totalIsGuess: z.boolean(),
  usedBytes: bytesSchema.nullable(),
  freeBytes: bytesSchema.nullable(),
  parts: z.array(cloudPartSchema),
  outlook: cloudOutlookSchema,
  /** One reading a day, oldest first. */
  history: z.array(z.object({ day: daySchema, usedBytes: bytesSchema })),
  /** The last day a file was added or changed, once file names are read. */
  lastChangedOn: daySchema.nullable(),
  /** What the person's own transactions say it costs. */
  cost: cloudCostSchema.nullable(),
});
export type CloudAccount = z.infer<typeof cloudAccountSchema>;

export const cloudQuestionSchema = z.object({
  accountId: idSchema,
  kind: cloudQuestionKindSchema,
  provider: cloudProviderSchema,
  title: z.string().min(1),
  reason: z.string().min(1),
  yesLabel: z.string().min(1),
  noLabel: z.string().min(1),
  /** The provider's own page, where the person finishes it. */
  url: z.url(),
});
export type CloudQuestion = z.infer<typeof cloudQuestionSchema>;

export const cloudStorageSchema = z.object({
  accounts: z.array(cloudAccountSchema),
  questions: z.array(cloudQuestionSchema),
  /** What can be added now. A provider nohmi has no app for on this server is left out. */
  available: z.array(cloudProviderSchema),
  /** Google addresses already connected for Mail or Calendar and not added here. */
  googleAddresses: z.array(z.string()),
});
export type CloudStorage = z.infer<typeof cloudStorageSchema>;

/** How far a sign-in reaches: how full it is, file names, opening files, and changing them. */
export const cloudReachSchema = z.enum(["totals", "files", "read", "change"]);
export type CloudReach = z.infer<typeof cloudReachSchema>;

export const connectCloudInputSchema = z
  .strictObject({
    provider: z.enum(["google", "dropbox"]),
    reach: cloudReachSchema.default("totals"),
    /** The Google address to offer first. */
    address: z.email().optional(),
  })
  .refine(
    ({ provider, reach }) => provider !== "google" || reach === "totals" || reach === "files",
    "Agents can’t use Google files in nohmi yet.",
  );
export type ConnectCloudInput = z.input<typeof connectCloudInputSchema>;

/** What the provider's sign-in page led to, as it is written in the address nohmi opens after. */
export const cloudConnectProblemSchema = z.enum(["cancelled", "expired", "permission", "failed"]);
export type CloudConnectProblem = z.infer<typeof cloudConnectProblemSchema>;
export const cloudStoragePath = "/settings/cloud-storage";

export const answerCloudQuestionInputSchema = z.strictObject({
  kind: cloudQuestionKindSchema,
  yes: z.boolean(),
});
export type AnswerCloudQuestionInput = z.infer<typeof answerCloudQuestionInputSchema>;

export const updateCloudAccountInputSchema = z
  .strictObject({
    agentAccess: cloudAgentAccessSchema.optional(),
    /** iCloud only: Apple does not say which plan someone has. */
    totalBytes: z.int().positive().optional(),
  })
  .refine((input) => Object.keys(input).length > 0, "Say what to change.");
export type UpdateCloudAccountInput = z.infer<typeof updateCloudAccountInputSchema>;

/** What a Mac reads from iCloud. */
export const icloudReadingSchema = z.strictObject({
  remainingBytes: bytesSchema,
  /** iCloud Drive's files. Null when the Mac may not look at them. */
  driveBytes: bytesSchema.nullable(),
  driveFiles: z.int().nonnegative().nullable(),
});
export type ICloudReading = z.infer<typeof icloudReadingSchema>;

const GB = 1024 ** 3;
const TB = 1024 ** 4;
/** The plans Apple sells, smallest first. */
export const icloudPlans = [5 * GB, 50 * GB, 200 * GB, 2 * TB, 6 * TB, 12 * TB] as const;

/** The smallest plan with this much room left. It can be too small, never too large by mistake. */
export const guessICloudPlan = (remainingBytes: number): number =>
  icloudPlans.find((plan) => plan >= remainingBytes) ?? remainingBytes;

const trimmed = (value: number) =>
  (value < 10 ? value.toFixed(1).replace(/\.0$/, "") : Math.round(value)).toString();

/** "1.3 TB", "76 GB". Providers count in 1,024s and call the result GB, so this does too. */
export function formatStorage(bytes: number): string {
  if (bytes < 1024 ** 2) return bytes ? "Under 1 MB" : "0 GB";
  // Rounded before the unit is chosen, so 1,023.9 GB reads as 1 TB.
  if (Math.round(bytes / GB) >= 1024) return `${trimmed(bytes / TB)} TB`;
  if (Math.round(bytes / 1024 ** 2) >= 1024) return `${trimmed(bytes / GB)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

const DAY = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;
const median = (values: number[]) => {
  const sorted = values.sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
};

/** How many recent days set the pace, and how many are needed before nohmi names a date. */
const PACE_DAYS = 60;
const LEAST_DAYS = 7;
const YEAR = 365;

/**
 * When an account fills at its recent pace. The pace is the middle of every pair of days, so one
 * large upload or cleanup does not move the date.
 */
export function cloudOutlook(
  history: readonly { day: string; usedBytes: number }[],
  totalBytes: number | null,
): CloudOutlook {
  const last = history.at(-1);
  if (!last || totalBytes === null) return { state: "unknown", fillsOn: null };
  const free = totalBytes - last.usedBytes;
  if (free <= 0) return { state: "full", fillsOn: null };
  const today = dayNumber(last.day);
  const recent = history
    .map(({ day, usedBytes }) => ({ at: dayNumber(day), usedBytes }))
    .filter(({ at }) => today - at < PACE_DAYS);
  if (today - (recent[0]?.at ?? today) < LEAST_DAYS - 1) return { state: "unknown", fillsOn: null };
  const paces = recent.flatMap((from, index) =>
    recent.slice(index + 1).map((to) => (to.usedBytes - from.usedBytes) / (to.at - from.at)),
  );
  const pace = median(paces);
  const daysLeft = pace > 0 ? Math.floor(free / pace) : Number.POSITIVE_INFINITY;
  return daysLeft > YEAR
    ? { state: "roomy", fillsOn: null }
    : {
        state: "filling",
        fillsOn: new Date((today + daysLeft) * DAY).toISOString().slice(0, 10),
      };
}

/** How close a fill-up date has to be before nohmi raises it. */
export const CLOUD_SOON_DAYS = 14;
export function cloudFillsSoon({ outlook }: Pick<CloudAccount, "outlook">, today: string): boolean {
  return (
    outlook.state === "full" ||
    (!!outlook.fillsOn && dayNumber(outlook.fillsOn) - dayNumber(today) <= CLOUD_SOON_DAYS)
  );
}

/** What stops working when an account has no room left. */
export const cloudFullConsequence: Record<CloudProvider, string> = {
  google: "Then Gmail can stop getting mail.",
  icloud: "Then your photos and backups stop saving.",
  dropbox: "Then new files stop syncing.",
};

export const cloudDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

const counted = ["no", "one", "both", "all three", "all four", "all five", "all six"];

/** The one line over all accounts, and the one under it. Trouble is named before calm. */
export function cloudHeadline(
  accounts: readonly CloudAccount[],
  today: string,
): { title: string; detail: string; trouble: boolean } {
  const named = (account: CloudAccount) => cloudProviderNames[account.provider];
  const full = accounts.find(({ outlook }) => outlook.state === "full");
  if (full)
    return {
      title: `${named(full)} is full`,
      detail: cloudFullConsequence[full.provider]
        .replace("Then ", "")
        .replace(/^./, (first) => first.toUpperCase()),
      trouble: true,
    };
  const soon = accounts
    .filter((account) => cloudFillsSoon(account, today))
    .sort((left, right) =>
      (left.outlook.fillsOn as string).localeCompare(right.outlook.fillsOn as string),
    )[0];
  if (soon)
    return {
      title: `${named(soon)} fills up ${cloudDate(soon.outlook.fillsOn as string)}`,
      detail: cloudFullConsequence[soon.provider],
      trouble: true,
    };
  const signedOut = accounts.find(({ status }) => status === "reconnect");
  if (signedOut)
    return {
      title: `Sign in to ${named(signedOut)} again`,
      detail: "nohmi can’t see how full it is until you do.",
      trouble: true,
    };
  const read = accounts.filter(({ readAt }) => readAt);
  if (!read.length)
    return { title: "Reading your storage", detail: "This takes a minute.", trouble: false };
  const filling = read.filter(({ outlook }) => outlook.fillsOn);
  const next = filling.sort((left, right) =>
    (left.outlook.fillsOn as string).localeCompare(right.outlook.fillsOn as string),
  )[0];
  if (next)
    return {
      title: "Room for now",
      detail: `At this pace ${named(next)} fills up ${cloudDate(next.outlook.fillsOn as string)}.`,
      trouble: false,
    };
  const settled = read.every(({ outlook }) => outlook.state === "roomy");
  const where =
    read.length === 1
      ? `In ${named(read[0] as CloudAccount)}`
      : `In ${counted[read.length] ?? "all of them"}`;
  return {
    title: "Plenty of room",
    detail: settled
      ? `${where}, for at least a year.`
      : "nohmi names a date after a week of readings.",
    trouble: false,
  };
}
