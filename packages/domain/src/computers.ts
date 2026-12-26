import { z } from "zod";
import { icloudReadingSchema, icloudResultSchema, icloudWorkSchema } from "./cloud-storage.js";
import { idSchema, isoDateTimeSchema } from "./common.js";

/** The person's own computers. The app calls them Devices. */
export const computerPlatforms = ["macos", "windows"] as const;
export const computerPlatformSchema = z.enum(computerPlatforms);
export type ComputerPlatform = z.infer<typeof computerPlatformSchema>;

export const computerKindSchema = z.enum(["mini", "laptop", "desktop"]);
export type ComputerKind = z.infer<typeof computerKindSchema>;

/** What one connected app may do on one computer. Off is the absence of a grant. */
export const computerAccessLevelSchema = z.enum(["off", "look", "run"]);
export type ComputerAccessLevel = z.infer<typeof computerAccessLevelSchema>;

export const computerActionKinds = ["wake", "restart_nohmi", "restart", "clear"] as const;
export const computerActionKindSchema = z.enum(computerActionKinds);
export type ComputerActionKind = z.infer<typeof computerActionKindSchema>;

/**
 * `asked`: an agent wants it and the person has not answered. `waiting`: nobody has picked it up.
 * `running`: a computer has it. The rest are final.
 */
export const computerActionStatusSchema = z.enum([
  "asked",
  "waiting",
  "running",
  "done",
  "failed",
  "declined",
]);
export type ComputerActionStatus = z.infer<typeof computerActionStatusSchema>;

const bytes = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const percent = z.number().min(0).max(100);
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const computerReadingSchema = z.strictObject({
  osVersion: z.string().trim().min(1).max(40),
  uptimeSeconds: z.number().int().nonnegative(),
  processorPercent: percent.nullable(),
  memory: z.strictObject({ usedBytes: bytes, totalBytes: bytes, tight: z.boolean() }).nullable(),
  disk: z
    .strictObject({ totalBytes: bytes.positive(), freeBytes: bytes })
    .refine(
      ({ freeBytes, totalBytes }) => freeBytes <= totalBytes,
      "Free space is over the total.",
    ),
  heat: z.enum(["normal", "warm", "hot"]).nullable(),
  battery: z
    .strictObject({ percent, onPower: z.boolean(), healthPercent: percent.nullable() })
    .nullable(),
  /** Null when the computer can't say. An empty list means it is up to date. */
  updates: z.array(z.string().trim().min(1).max(80)).max(20).nullable(),
  /** A copy of the whole computer. Null when it can't say. */
  copy: z.strictObject({ set: z.boolean(), lastAt: isoDateTimeSchema.nullable() }).nullable(),
  /** Only on the computer nohmi runs on. */
  nohmi: z.strictObject({ backupAt: isoDateTimeSchema.nullable() }).nullable(),
});
export type ComputerReading = z.infer<typeof computerReadingSchema>;

export const computerStorageSchema = z.strictObject({
  measuredAt: isoDateTimeSchema,
  items: z.array(z.strictObject({ name: z.string().trim().min(1).max(60), bytes })).max(12),
});
export type ComputerStorage = z.infer<typeof computerStorageSchema>;

export const computerCleanupSchema = z.strictObject({
  /** Names one exact list of files, kept on the computer. Only that list can be cleared. */
  digest: digestSchema,
  /** What the files are, such as "old game backups". */
  label: z.string().trim().min(1).max(60),
  /** What stays, as a sentence. */
  keeps: z.string().trim().min(1).max(120).nullable(),
  bytes: bytes.positive(),
  /** Every file the digest covers, the largest first, so a yes is about names the person could read. */
  files: z
    .array(
      z.strictObject({
        name: z.string().trim().min(1).max(255),
        bytes,
        changedAt: isoDateTimeSchema,
      }),
    )
    .max(200),
});
export type ComputerCleanup = z.infer<typeof computerCleanupSchema>;

/** Where a wake-up is sent. It stays on the server: no screen, agent or log shows it. */
export const computerWakeAddressSchema = z.strictObject({
  mac: z.string().regex(/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/),
  broadcast: z.ipv4(),
});
export type ComputerWakeAddress = z.infer<typeof computerWakeAddressSchema>;

export const computerReportSchema = z.strictObject({
  reporter: z.string().trim().min(1).max(20),
  reading: computerReadingSchema,
  /** What this computer's own settings let it do when asked. */
  can: z.array(computerActionKindSchema).max(computerActionKinds.length),
  wake: z.array(computerWakeAddressSchema).max(6),
  storage: computerStorageSchema.optional(),
  /** How much room iCloud has left, about once an hour. Cloud storage shows it. */
  icloud: icloudReadingSchema.optional(),
  /** This Mac has iCloud and can list and move its files, which it does only when asked. */
  icloudFiles: z.boolean().default(false),
  icloudResults: z.array(icloudResultSchema).max(50).default([]),
  /** Null when nothing can be cleared now. Left out when it was not checked. */
  cleanup: computerCleanupSchema.nullable().optional(),
  results: z
    .array(
      z.strictObject({
        id: idSchema,
        ok: z.boolean(),
        /** What came of a clear, or a short reason it failed. */
        freedBytes: bytes.optional(),
        reason: z.string().trim().max(200).optional(),
      }),
    )
    .max(10)
    .default([]),
});
export type ComputerReport = z.infer<typeof computerReportSchema>;

export const computerOrderSchema = z.strictObject({
  id: idSchema,
  kind: computerActionKindSchema,
  digest: digestSchema.optional(),
  wake: z.array(computerWakeAddressSchema).optional(),
});
export type ComputerOrder = z.infer<typeof computerOrderSchema>;
export const computerReportReplySchema = z.strictObject({
  orders: z.array(computerOrderSchema),
  icloud: icloudWorkSchema.optional(),
});
export type ComputerReportReply = z.infer<typeof computerReportReplySchema>;

const computerNameSchema = z.string().trim().min(1).max(40);
export const pairComputerSchema = z.strictObject({
  code: z.string().trim().min(8).max(80),
  name: computerNameSchema,
  platform: computerPlatformSchema,
  kind: computerKindSchema,
  /** A fingerprint of its hardware, to tell it from another of the same model. */
  machine: digestSchema,
});
export type PairComputerInput = z.infer<typeof pairComputerSchema>;

/** How long a setup line works. */
export const computerPairingMs = 30 * 60_000;
export const computerPairingSchema = z.strictObject({
  /** Also the id of the "added" event once a computer has used the line. */
  id: idSchema,
  expiresAt: isoDateTimeSchema,
  /** The one line to run on each kind of computer. It works once. */
  commands: z.strictObject({ macos: z.string(), windows: z.string() }),
});
export type ComputerPairing = z.infer<typeof computerPairingSchema>;

export const updateComputerSchema = z
  .strictObject({ name: computerNameSchema.optional(), alwaysOn: z.boolean().optional() })
  .refine((value) => Object.keys(value).length > 0, "Change something.");
export type UpdateComputerInput = z.infer<typeof updateComputerSchema>;

export const runComputerActionSchema = z
  .strictObject({ kind: computerActionKindSchema, digest: digestSchema.optional() })
  .refine(({ kind, digest }) => (kind === "clear") === (digest !== undefined), {
    message: "Clearing needs the digest of the list that was shown, and nothing else takes one.",
    path: ["digest"],
  });
export type RunComputerActionInput = z.infer<typeof runComputerActionSchema>;

export const setComputerAccessSchema = z.strictObject({
  connectionId: idSchema,
  level: computerAccessLevelSchema,
});
export type SetComputerAccessInput = z.infer<typeof setComputerAccessSchema>;

export const answerComputerQuestionSchema = z.strictObject({
  id: z.string().min(1).max(200),
  answer: z.enum(["yes", "no"]),
});
export type AnswerComputerQuestionInput = z.infer<typeof answerComputerQuestionSchema>;

export const computerActionSchema = z.strictObject({
  id: idSchema,
  computerId: idSchema,
  kind: computerActionKindSchema,
  status: computerActionStatusSchema,
  /** The app that asked, or null when the person did. */
  askedBy: z.string().nullable(),
  /** What a clear is about. */
  label: z.string().nullable(),
  bytes: bytes.nullable(),
  /** Why it failed, as a sentence. */
  reason: z.string().nullable(),
  askedAt: isoDateTimeSchema,
  finishedAt: isoDateTimeSchema.nullable(),
});
export type ComputerAction = z.infer<typeof computerActionSchema>;

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const computerDaySchema = z.strictObject({
  day: daySchema,
  usedBytes: bytes,
  totalBytes: bytes,
});
export type ComputerDay = z.infer<typeof computerDaySchema>;

export const computerRoomSchema = z.strictObject({
  usedBytes: bytes,
  freeBytes: bytes,
  totalBytes: bytes,
  low: z.boolean(),
  /** The day it fills up at the pace of the last few weeks. Null when it isn't filling up. */
  fullOn: daySchema.nullable(),
  /** The day too little is left for updates. */
  tightOn: daySchema.nullable(),
  /** There are enough days to tell, and it won't fill up within half a year. */
  lasting: z.boolean(),
});
export type ComputerRoom = z.infer<typeof computerRoomSchema>;

export const computerSchema = z.strictObject({
  id: idSchema,
  name: computerNameSchema,
  platform: computerPlatformSchema,
  kind: computerKindSchema,
  alwaysOn: z.boolean(),
  /** It reported in the last few minutes. When false, every number is from `lastSeenAt`. */
  on: z.boolean(),
  lastSeenAt: isoDateTimeSchema.nullable(),
  reading: computerReadingSchema.nullable(),
  room: computerRoomSchema.nullable(),
  storage: computerStorageSchema.nullable(),
  cleanup: computerCleanupSchema.nullable(),
  /** What can be done to it now. Waking needs another computer that is on. */
  can: z.array(computerActionKindSchema),
  /** The computer that would send its wake-up. */
  wokenBy: z.string().nullable(),
  /** Up to 30 days of storage, oldest first. */
  days: z.array(computerDaySchema),
  /** The latest action of each kind that is open or recent. */
  actions: z.array(computerActionSchema),
  /** Which connected apps can reach it. Only the person sees this. */
  access: z.array(z.strictObject({ connectionId: idSchema, level: z.enum(["look", "run"]) })),
});
export type Computer = z.infer<typeof computerSchema>;

export const computerQuestionKinds = [
  "clear",
  "restart",
  "restart_nohmi",
  "wake",
  "room",
  "update",
  "copy",
  "quiet",
] as const;
export const computerQuestionSchema = z.strictObject({
  /** What yes does. Screens go by this, never by the words on the button. */
  kind: z.enum(computerQuestionKinds),
  id: z.string().min(1).max(200),
  computerId: idSchema,
  computerName: z.string(),
  title: z.string(),
  detail: z.string(),
  yes: z.string(),
  no: z.string(),
  /** The person can look at the exact files first. */
  files: z.boolean(),
});
export type ComputerQuestion = z.infer<typeof computerQuestionSchema>;

export const computerEventSchema = z.strictObject({
  id: idSchema,
  computerId: idSchema,
  title: z.string(),
  detail: z.string().nullable(),
  kind: z.enum(["action", "update", "restart", "added"]),
  at: isoDateTimeSchema,
});
export type ComputerEvent = z.infer<typeof computerEventSchema>;

export const computerOverviewSchema = z.strictObject({
  computers: z.array(computerSchema),
  /** At most one at a time, whichever matters most. */
  question: computerQuestionSchema.nullable(),
  lately: z.array(computerEventSchema),
  asOf: isoDateTimeSchema,
});
export type ComputerOverview = z.infer<typeof computerOverviewSchema>;

const day = 86_400_000;
const gigabyte = 1_000_000_000;
/** Two missed reports are ordinary. Longer than this and it is off, asleep or offline. */
export const computerQuietMs = 5 * 60_000;
export const isComputerOn = (lastSeenAt: Date | null, now: Date) =>
  !!lastSeenAt && now.getTime() - lastSeenAt.getTime() <= computerQuietMs;

/** Whole gigabytes the way a Mac counts them, and one decimal under ten. */
export function byteWords(value: number) {
  const gb = value / gigabyte;
  if (gb >= 1000) return `${(gb / 1000).toFixed(1).replace(/\.0$/, "")} TB`;
  if (gb >= 10) return `${Math.round(gb)} GB`;
  if (gb >= 1) return `${gb.toFixed(1).replace(/\.0$/, "")} GB`;
  return `${Math.round(value / 1_000_000)} MB`;
}

/** What a computer needs free to install its own updates and, on the Mini, nohmi's. */
export const roomNeeded = (totalBytes: number) =>
  Math.min(20 * gigabyte, Math.max(6 * gigabyte, totalBytes * 0.025));

const dayNumber = (value: string) => Date.parse(`${value}T00:00:00Z`) / day;
const dayText = (value: number) => new Date(value * day).toISOString().slice(0, 10);

/**
 * How storage is going. The pace is a straight line through the days since the last big drop, so a
 * cleanup doesn't hide what came after it. Fewer than three days, or a pace that would take more
 * than half a year, makes no promise.
 */
export function computerRoom(
  disk: ComputerReading["disk"],
  days: readonly ComputerDay[],
  today: string,
): ComputerRoom {
  const { totalBytes, freeBytes } = disk;
  const usedBytes = totalBytes - freeBytes;
  const past = [...days]
    .filter(
      (entry) =>
        entry.totalBytes === totalBytes &&
        entry.day <= today &&
        dayNumber(entry.day) > dayNumber(today) - 30,
    )
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  let start = 0;
  for (let index = 1; index < past.length; index += 1) {
    const before = past[index - 1];
    const after = past[index];
    if (before && after && before.usedBytes - after.usedBytes > totalBytes * 0.02) start = index;
  }
  const since = past.slice(start);
  const first = since[0];
  const last = since.at(-1);
  const needed = roomNeeded(totalBytes);
  let fullOn: string | null = null;
  let tightOn: string | null = null;
  let lasting = false;
  if (first && last && dayNumber(last.day) - dayNumber(first.day) >= 2 && since.length >= 3) {
    const meanX = since.reduce((sum, entry) => sum + dayNumber(entry.day), 0) / since.length;
    const meanY = since.reduce((sum, entry) => sum + entry.usedBytes, 0) / since.length;
    const top = since.reduce(
      (sum, entry) => sum + (dayNumber(entry.day) - meanX) * (entry.usedBytes - meanY),
      0,
    );
    const bottom = since.reduce((sum, entry) => sum + (dayNumber(entry.day) - meanX) ** 2, 0);
    const pace = top / bottom;
    if (pace > 0 && freeBytes / pace <= 180) {
      const on = (left: number) => dayText(dayNumber(today) + Math.max(0, Math.floor(left / pace)));
      fullOn = on(freeBytes);
      tightOn = on(freeBytes - needed);
    } else lasting = true;
  }
  const low =
    freeBytes < needed * 2 ||
    (tightOn !== null &&
      dayNumber(tightOn) - dayNumber(today) <= 7 &&
      // A big disk taking one large download is not running out.
      freeBytes < totalBytes * 0.2);
  return { usedBytes, freeBytes, totalBytes, low, fullOn, tightOn, lasting };
}

/** "The Mac Mini", for a name inside a sentence. A name the person chose stays as it is. */
export const theComputer = (name: string) =>
  /^(mac ?mini|mac ?book|windows pc|pc|imac|mac studio)/i.test(name) ? `the ${name}` : name;
/** The same at the start of a sentence. */
export const aboutComputer = (name: string) => {
  const it = theComputer(name);
  return it.charAt(0).toUpperCase() + it.slice(1);
};

/** "Thursday" within a week, "February 10" after that. */
export function roomDay(value: string, today: string) {
  const away = dayNumber(value) - dayNumber(today);
  if (away <= 0) return "today";
  if (away === 1) return "tomorrow";
  return new Date(dayNumber(value) * day).toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...(away < 7 ? { weekday: "long" } : { month: "long", day: "numeric" }),
  });
}

/** The line under how much is free. */
export function roomSentence(computer: Pick<Computer, "room" | "reading">, today: string) {
  const { room, reading } = computer;
  if (!room) return null;
  if (room.low && room.tightOn)
    return `${reading?.nohmi ? "nohmi" : "It"} can’t update after ${roomDay(room.tightOn, today)}.`;
  if (room.low) return "Too little for its next updates.";
  if (room.fullOn) return `Room until about ${roomDay(room.fullOn, today)}.`;
  // Too few days to tell is not the same as plenty of room.
  return room.lasting ? "Room for at least half a year." : null;
}

export const actionQuestion = (
  kind: ComputerActionKind,
  name: string,
  clear?: { bytes: number; label: string } | null,
) =>
  ({
    wake: `Wake ${theComputer(name)}?`,
    restart_nohmi: "Restart nohmi?",
    restart: `Restart ${theComputer(name)}?`,
    clear: clear ? `Clear ${byteWords(clear.bytes)} of ${clear.label}?` : "Clear these files?",
  })[kind];

export type ComputerAnswer = { id: string; at: Date };
export type AskableComputer = Computer & {
  /** When the oldest update still waiting was first seen. */
  updateSince: string | null;
};
const updateWaits = 14 * day;
const quietFor = 30 * day;
/** An answer about storage lasts two weeks. The others are remembered for good. */
const roomAnswerLasts = 14 * day;

/** The one thing worth asking about, or null. It never returns something already answered. */
export function computerQuestion(
  computers: readonly AskableComputer[],
  answers: readonly ComputerAnswer[],
  now: Date,
  today: string,
): ComputerQuestion | null {
  const answered = (id: string, lasts = Number.POSITIVE_INFINITY) =>
    answers.some((answer) => answer.id === id && now.getTime() - answer.at.getTime() < lasts);
  const about = (computer: Computer) => ({ computerId: computer.id, computerName: computer.name });

  for (const computer of computers)
    for (const action of computer.actions)
      if (action.status === "asked")
        return {
          ...about(computer),
          kind: action.kind,
          id: `action:${action.id}`,
          title: actionQuestion(
            action.kind,
            computer.name,
            action.label && action.bytes ? { bytes: action.bytes, label: action.label } : null,
          ),
          detail: `${action.askedBy ?? "An agent"} is asking. ${
            {
              clear: "The files can’t be brought back.",
              restart_nohmi: "It is down for about a minute.",
              restart: computer.reading?.nohmi
                ? "nohmi goes with it for a few minutes."
                : "Anything open there closes.",
              wake: "",
            }[action.kind]
          }`.trim(),
          yes:
            action.kind === "clear"
              ? action.bytes
                ? `Clear ${byteWords(action.bytes)}`
                : "Clear them"
              : "Restart",
          no: action.kind === "clear" ? "Keep them" : "Not now",
          files: action.kind === "clear",
        };

  for (const computer of computers) {
    const { room } = computer;
    const cleanup = computer.can.includes("clear") ? computer.cleanup : null;
    // A computer that is off keeps old numbers, and nothing could be done there now.
    if (!room?.low || !computer.on) continue;
    const busy = computer.actions.some(
      ({ kind, status }) => kind === "clear" && (status === "waiting" || status === "running"),
    );
    const id = cleanup ? `clear:${computer.id}:${cleanup.digest}` : `room:${computer.id}`;
    if (busy || answered(`room:${computer.id}`, roomAnswerLasts)) continue;
    const left = `${byteWords(room.freeBytes)} is left${
      room.tightOn
        ? ` and ${computer.reading?.nohmi ? "nohmi" : theComputer(computer.name)} can’t update after ${roomDay(room.tightOn, today)}`
        : ""
    }.`;
    return cleanup
      ? {
          ...about(computer),
          kind: "clear",
          id,
          title: actionQuestion("clear", computer.name, cleanup),
          detail: [left, cleanup.keeps, "These files can’t be brought back."]
            .filter(Boolean)
            .join(" "),
          yes: `Clear ${byteWords(cleanup.bytes)}`,
          no: "Keep them",
          files: true,
        }
      : {
          ...about(computer),
          kind: "room",
          id,
          title: `Make room on ${theComputer(computer.name)}?`,
          detail: `${left} Yes adds it to your tasks.`,
          yes: "Add a task",
          no: "Not now",
          files: false,
        };
  }

  for (const computer of computers) {
    const version = computer.reading?.updates?.[0];
    const id = `update:${computer.id}:${version}`;
    if (
      !version ||
      !computer.updateSince ||
      now.getTime() - Date.parse(computer.updateSince) < updateWaits ||
      answered(id)
    )
      continue;
    return {
      ...about(computer),
      kind: "update",
      id,
      title: `Update ${theComputer(computer.name)}?`,
      detail: `${version} has been waiting two weeks. Yes adds it to your tasks.`,
      yes: "Add a task",
      no: "Skip this one",
      files: false,
    };
  }

  for (const computer of computers) {
    const id = `copy:${computer.id}`;
    if (computer.reading?.copy?.set !== false || answered(id)) continue;
    return {
      ...about(computer),
      kind: "copy",
      id,
      title: `Set up a copy of ${theComputer(computer.name)}?`,
      detail: `${computer.platform === "macos" ? "Time Machine is off" : "It has no backup"}, so its own files exist once. Yes adds it to your tasks.`,
      yes: "Add a task",
      no: "It’s fine",
      files: false,
    };
  }

  for (const computer of computers) {
    if (!computer.lastSeenAt || now.getTime() - Date.parse(computer.lastSeenAt) < quietFor)
      continue;
    const id = `quiet:${computer.id}:${computer.lastSeenAt.slice(0, 10)}`;
    if (answered(id)) continue;
    return {
      ...about(computer),
      kind: "quiet",
      id,
      title: `Remove ${theComputer(computer.name)}?`,
      detail: `nohmi hasn’t heard from it since ${roomDay(computer.lastSeenAt.slice(0, 10), "1970-01-01")}. You can add it again.`,
      yes: "Remove it",
      no: "Keep it",
      files: false,
    };
  }
  return null;
}

/**
 * What Devices says at the top: what is fine, what isn't, and what it can't know. With a question
 * right under it, it never says that nothing needs the person.
 */
export function computersSentence(
  computers: readonly Computer[],
  today: string,
  question: ComputerQuestion | null = null,
) {
  const low = computers.find(({ on, room }) => on && room?.low);
  if (low?.room)
    return {
      title: `${aboutComputer(low.name)} is running out of room`,
      detail: `${byteWords(low.room.freeBytes)} free. ${roomSentence(low, today) ?? ""}`.trim(),
      tone: "tight" as const,
    };
  const on = computers.filter((computer) => computer.on);
  const off = computers.filter((computer) => !computer.on);
  const [first] = on;
  const silent = off.length === 1 && !off[0]?.lastSeenAt;
  const quiet =
    off.length === 1 && off[0]
      ? silent
        ? `${aboutComputer(off[0].name)} hasn’t reported yet.`
        : `${aboutComputer(off[0].name)} is off or asleep, so nohmi can’t tell.`
      : off.length
        ? `${off.length} are off or asleep, so nohmi can’t tell.`
        : null;
  if (!first && off.every(({ lastSeenAt }) => !lastSeenAt))
    return {
      title: off.length === 1 ? "Waiting to hear from it" : "Waiting to hear from them",
      detail: "The first numbers come as soon as the setup finishes.",
      tone: "fog" as const,
    };
  if (!first)
    return {
      title:
        computers.length === 1 && computers[0]
          ? `${aboutComputer(computers[0].name)} is off`
          : "They’re all off",
      detail: "The numbers are from when they were last on.",
      tone: "fog" as const,
    };
  return {
    title:
      on.length === 1
        ? `${aboutComputer(first.name)} is fine`
        : on.every(({ platform }) => platform === "macos")
          ? "Your Macs are fine"
          : "Your computers are fine",
    detail: quiet ?? (question ? "One thing to decide." : "Nothing needs you."),
    tone: "okay" as const,
  };
}

/** What finished, in the past tense, for the list of what happened lately. */
export function actionResult(
  { kind, status, bytes: size, label }: Pick<ComputerAction, "kind" | "status" | "bytes" | "label">,
  name: string,
): string | null {
  const it = theComputer(name);
  if (status === "done")
    return {
      wake: `${aboutComputer(name)} woke up`,
      restart_nohmi: "nohmi restarted",
      restart: `${aboutComputer(name)} restarted`,
      clear: size ? `Cleared ${byteWords(size)} on ${it}` : `Cleared ${label ?? "files"} on ${it}`,
    }[kind];
  if (status === "failed")
    return {
      wake: `${aboutComputer(name)} didn’t wake up`,
      restart_nohmi: "nohmi didn’t restart",
      restart: `${aboutComputer(name)} didn’t restart`,
      clear: `${aboutComputer(name)} couldn’t clear ${label ?? "the files"}`,
    }[kind];
  return null;
}
