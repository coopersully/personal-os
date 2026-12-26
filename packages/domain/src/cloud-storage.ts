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

export const cloudQuestionKindSchema = z.enum(["empty_trash", "stop_paying", "clean_up"]);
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
  /**
   * How a Mac gets on with iCloud's file names, and null everywhere else.
   * - `waiting`: they are on, and no Mac has started. An older reporter can't.
   * - `blocked`: macOS doesn't let that Mac open iCloud Drive.
   * - `ready`: a Mac looks after them.
   */
  names: z.enum(["waiting", "blocked", "ready"]).nullable(),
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
  /** The provider's own page, where the person finishes it. Null when yes is enough. */
  url: z.url().nullable(),
  /** The files an agent wants to put in the trash, for `clean_up`. */
  batchId: idSchema.nullable(),
});
export type CloudQuestion = z.infer<typeof cloudQuestionSchema>;

export const cloudFileSchema = z.object({
  id: z.string().min(1),
  accountId: idSchema,
  provider: cloudProviderSchema,
  name: z.string(),
  /** Where it is, as people read it: "Taxes/2026". Empty at the top level. */
  folder: z.string(),
  size: bytesSchema,
  modifiedAt: isoDateTimeSchema,
  openedAt: isoDateTimeSchema.nullable(),
  /** The file in the provider's own app or site. */
  url: z.url(),
});
export type CloudFile = z.infer<typeof cloudFileSchema>;

/**
 * - `best`: names that match, newest first.
 * - `largest`: the biggest files first.
 * - `oldest`: untouched for longest first.
 */
export const searchCloudFilesInputSchema = z.object({
  q: z.string().trim().max(200).default(""),
  accountId: idSchema.optional(),
  sort: z.enum(["best", "largest", "oldest"]).default("best"),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type SearchCloudFilesInput = z.input<typeof searchCloudFilesInputSchema>;
export const cloudFilesSchema = z.object({
  files: z.array(cloudFileSchema),
  more: z.boolean(),
  /** Accounts whose names are not all read yet, so something can be missing. */
  reading: z.array(idSchema),
});
export type CloudFiles = z.infer<typeof cloudFilesSchema>;

export const openedCloudFileSchema = z.object({
  file: cloudFileSchema,
  /** The contents, for plain text up to 200 KB. */
  text: z.string().nullable(),
  /** The contents of any file, for four hours. */
  downloadUrl: z.url(),
});
export type OpenedCloudFile = z.infer<typeof openedCloudFileSchema>;

const cloudPathSchema = z
  .string()
  .max(1_000)
  .regex(/^(\/[^/\0]+)+$/, "Write the whole path, starting with a slash.")
  .refine(
    (path) =>
      !path.split("/").some((part) => part === "." || part === ".." || part !== part.trim()),
    "That path can’t be used.",
  );
export const changeCloudFilesInputSchema = z.strictObject({
  accountId: idSchema,
  /** Shown to the person beside what changed. */
  reason: z.string().trim().min(1).max(200),
  files: z
    .array(
      z.union([
        /** Where the file goes, name included. Renaming is a move within the same folder. */
        z.strictObject({ id: z.string().min(1).max(200), moveTo: cloudPathSchema }),
        z.strictObject({ id: z.string().min(1).max(200), trash: z.literal(true) }),
      ]),
    )
    .min(1)
    .max(200)
    .refine(
      (files) => new Set(files.map(({ id }) => id)).size === files.length,
      "Name each file once.",
    ),
});
export type ChangeCloudFilesInput = z.infer<typeof changeCloudFilesInputSchema>;

/** How long Dropbox can bring back a deleted file on every plan. */
export const CLOUD_UNDO_DAYS = 30;
/**
 * `asked` waits for the person's yes. `waiting` and `undoing` are on their way to the provider.
 * `failed` says why in `problem`, and nothing happened to the file.
 */
export const cloudChangeStatusSchema = z.enum([
  "asked",
  "waiting",
  "done",
  "failed",
  "declined",
  "undoing",
  "undone",
]);
export type CloudChangeStatus = z.infer<typeof cloudChangeStatusSchema>;
export const cloudChangeSchema = z.object({
  /** One request. Its files are answered and undone together. */
  id: idSchema,
  accountId: idSchema,
  provider: cloudProviderSchema,
  /** The app that asked, or null when the person did. */
  askedBy: z.string().nullable(),
  reason: z.string(),
  /** The furthest behind of its files. */
  status: cloudChangeStatusSchema,
  canUndo: z.boolean(),
  bytes: bytesSchema,
  createdAt: isoDateTimeSchema,
  files: z.array(
    z.object({
      name: z.string(),
      size: bytesSchema,
      from: z.string(),
      /** Null when it goes to the trash. */
      to: z.string().nullable(),
      status: cloudChangeStatusSchema,
      problem: z.string().nullable(),
    }),
  ),
});
export type CloudChange = z.infer<typeof cloudChangeSchema>;

/** What one request did, for the list of what happened lately. */
export function cloudChangeTitle({ files, provider, status }: CloudChange): string {
  const place = cloudProviderNames[provider];
  // One file can fail while the rest go through, so only what happened is counted.
  const failed = status === "failed" ? 0 : files.filter((file) => file.status === "failed").length;
  const settled = status === "done" || status === "undone";
  const counted = files.filter((file) =>
    settled ? file.status === status : status === "failed" || file.status !== "failed",
  );
  const [first] = counted;
  const what = counted.length === 1 && first ? first.name : `${counted.length} files`;
  const trashed = counted.every(({ to }) => to === null);
  const renamed = counted.every(
    ({ from, to }) =>
      to && from.slice(0, from.lastIndexOf("/")) === to.slice(0, to.lastIndexOf("/")),
  );
  const verb = trashed ? "trash" : renamed ? "rename" : "move";
  const past = { trash: "Put", rename: "Renamed", move: "Moved" }[verb];
  const doing = { trash: "Putting", rename: "Renaming", move: "Moving" }[verb];
  const end = `${trashed ? ` in ${place}’s trash` : ` in ${place}`}${failed ? `, ${failed} didn’t work` : ""}`;
  if (status === "declined") return `Kept ${what} in ${place}`;
  if (status === "undone") return `Undone: ${past.toLowerCase()} ${what}${end}`;
  if (status === "undoing") return `Undoing: ${past.toLowerCase()} ${what}${end}`;
  if (status === "failed") return `Couldn’t ${verb === "trash" ? "put" : verb} ${what}${end}`;
  return `${status === "done" ? past : doing} ${what}${end}`;
}

export const cloudStorageSchema = z.object({
  accounts: z.array(cloudAccountSchema),
  questions: z.array(cloudQuestionSchema),
  /** Files changed through nohmi in the last 30 days, newest first. */
  changes: z.array(cloudChangeSchema),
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
  /** `clean_up` is answered on its change instead. */
  kind: z.enum(["empty_trash", "stop_paying"]),
  yes: z.boolean(),
});
export type AnswerCloudQuestionInput = z.infer<typeof answerCloudQuestionInputSchema>;

export const updateCloudAccountInputSchema = z
  .strictObject({
    agentAccess: cloudAgentAccessSchema.optional(),
    /** iCloud only: with nothing to sign in to, a Mac may read file names once the person says so. */
    detail: cloudDetailSchema.optional(),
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

const icloudIdSchema = z.string().regex(/^\d{1,20}$/);
/** A path inside iCloud Drive, as the Mac writes it. */
const icloudPathSchema = z.string().min(2).max(1_024).startsWith("/");

/** One part of a full list of iCloud Drive, or word that macOS wouldn't open it. */
export const icloudNamesSchema = z.strictObject({
  /** The list nohmi asked for. Parts of an older one are refused. */
  list: idSchema,
  blocked: z.boolean().default(false),
  files: z
    .array(
      z.strictObject({
        id: icloudIdSchema,
        path: icloudPathSchema,
        size: bytesSchema,
        /** Seconds since 1970, as the Mac's disk has it. Below zero for an older date. */
        changed: z.int(),
      }),
    )
    .max(1_000),
  done: z.boolean(),
});
export type ICloudNames = z.infer<typeof icloudNamesSchema>;

/** Whether a new path would hide a file or stop iCloud from keeping it, such as in its own trash. */
export const icloudHides = (path: string) =>
  path.split("/").some((part) => /^\.|\.(icloud|nosync|tmp)$/i.test(part));

/** One file for the Mac to move. The Mac checks it is still the same file, and never replaces one. */
export const icloudOrderSchema = z.strictObject({
  id: idSchema,
  kind: z.enum(["move", "trash", "restore"]),
  file: icloudIdSchema,
  from: icloudPathSchema,
  /** Null for the trash. */
  to: icloudPathSchema.nullable(),
  size: bytesSchema,
  changed: z.int(),
  undo: z.boolean(),
});
export type ICloudOrder = z.infer<typeof icloudOrderSchema>;
export const icloudResultSchema = z.strictObject({
  id: idSchema,
  /** As the order had it, so a late answer to a change never counts as the answer to its undo. */
  undo: z.boolean(),
  ok: z.boolean(),
  /** Where the file is now. Null in the trash. */
  path: icloudPathSchema.nullable().optional(),
  reason: z.string().trim().max(200).optional(),
});
export type ICloudResult = z.infer<typeof icloudResultSchema>;
/** What a Mac is asked to do for iCloud: list the names again, and make these changes. */
export const icloudWorkSchema = z.strictObject({
  list: idSchema.nullable(),
  changes: z.array(icloudOrderSchema),
});
export type ICloudWork = z.infer<typeof icloudWorkSchema>;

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
/** Also true once it is full. A reading too old to trust says neither. */
export function cloudFillsSoon(
  { outlook, readAt }: Pick<CloudAccount, "outlook" | "readAt">,
  today: string,
): boolean {
  return (
    !cloudStaleSince({ readAt }, today) &&
    (outlook.state === "full" ||
      (!!outlook.fillsOn && dayNumber(outlook.fillsOn) - dayNumber(today) <= CLOUD_SOON_DAYS))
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

/** "Google", or its address where someone has two of them. */
export const cloudName = (
  account: Pick<CloudAccount, "id" | "label" | "provider">,
  all: readonly Pick<CloudAccount, "id" | "provider">[],
) =>
  account.label &&
  all.some(({ id, provider }) => id !== account.id && provider === account.provider)
    ? account.label
    : cloudProviderNames[account.provider];

/** Days after which a reading is too old to speak for today. A Mac that stays shut reads nothing. */
const STALE_DAYS = 2;
/** The day an account was last read, when that is a while ago. Otherwise null. */
export function cloudStaleSince(
  { readAt }: Pick<CloudAccount, "readAt">,
  today: string,
): string | null {
  const day = readAt?.slice(0, 10);
  return day && dayNumber(today) - dayNumber(day) > STALE_DAYS ? day : null;
}

/** With less than this left, an account isn't called roomy, however slowly it fills. */
const TIGHT_SHARE = 0.1;
const counted = ["no", "one", "both", "all three", "all four", "all five", "all six"];

/** The one line over all accounts, and the one under it. Trouble is named before calm. */
export function cloudHeadline(
  accounts: readonly CloudAccount[],
  today: string,
): { title: string; detail: string; trouble: boolean } {
  const named = (account: CloudAccount) => cloudName(account, accounts);
  const pressing = accounts.filter((account) => cloudFillsSoon(account, today));
  const full = pressing.find(({ outlook }) => outlook.state === "full");
  if (full)
    return {
      title: `${named(full)} is full`,
      detail: cloudFullConsequence[full.provider]
        .replace("Then ", "")
        .replace(/^./, (first) => first.toUpperCase()),
      trouble: true,
    };
  const soon = pressing.sort((left, right) =>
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
    return accounts.some(({ status }) => status === "unreachable")
      ? {
          title: "Couldn’t read your storage yet",
          detail: "nohmi keeps trying.",
          trouble: false,
        }
      : { title: "Reading your storage", detail: "This takes a minute.", trouble: false };
  // An old reading can't say there is room today.
  const fresh = read.filter((account) => !cloudStaleSince(account, today));
  if (!fresh.length) {
    const last = read
      .map(({ readAt }) => (readAt as string).slice(0, 10))
      .sort()
      .at(-1) as string;
    return {
      title: `Last read ${cloudDate(last)}`,
      detail: "nohmi reads your storage again as soon as it can.",
      trouble: false,
    };
  }
  const tight = fresh
    .map((account) => ({
      account,
      share:
        account.freeBytes !== null && account.totalBytes
          ? account.freeBytes / account.totalBytes
          : 1,
    }))
    .sort((left, right) => left.share - right.share)[0];
  if (tight && tight.share < TIGHT_SHARE) {
    const { fillsOn } = tight.account.outlook;
    return {
      title: `${named(tight.account)} has ${formatStorage(tight.account.freeBytes ?? 0)} left`,
      detail: fillsOn
        ? `At this pace it fills up ${cloudDate(fillsOn)}.`
        : `Of ${formatStorage(tight.account.totalBytes ?? 0)}.`,
      trouble: false,
    };
  }
  const filling = fresh.filter(({ outlook }) => outlook.fillsOn);
  const next = filling.sort((left, right) =>
    (left.outlook.fillsOn as string).localeCompare(right.outlook.fillsOn as string),
  )[0];
  if (next)
    return {
      title: "Room for now",
      detail: `At this pace ${named(next)} fills up ${cloudDate(next.outlook.fillsOn as string)}.`,
      trouble: false,
    };
  const settled = fresh.every(({ outlook }) => outlook.state === "roomy");
  const where =
    fresh.length === 1
      ? `In ${named(fresh[0] as CloudAccount)}`
      : fresh.length < accounts.length
        ? `In ${fresh.map(named).join(" and ")}`
        : `In ${counted[fresh.length] ?? "all of them"}`;
  const unread = accounts.filter((account) => !fresh.includes(account));
  return {
    title: "Plenty of room",
    detail: unread.length
      ? `${where}. nohmi has no recent reading of ${unread.map(named).join(" or ")}.`
      : settled
        ? `${where}, for at least a year.`
        : "nohmi names a date after a week of readings.",
    trouble: false,
  };
}
