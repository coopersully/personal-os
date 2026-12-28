import { expect, it } from "vitest";
import {
  type AskableComputer,
  actionQuestion,
  actionResult,
  byteWords,
  type ComputerDay,
  computerQuestion,
  computerRoom,
  computersSentence,
  isComputerOn,
  roomDay,
  roomSentence,
  runComputerActionSchema,
  theComputer,
} from "./computers.js";

const gb = 1_000_000_000;
const today = "2026-03-30";
const now = new Date(`${today}T15:00:00Z`);
const disk = (freeGb: number, totalGb = 256) => ({
  totalBytes: totalGb * gb,
  freeBytes: freeGb * gb,
});
/** Storage in use on the last `used.length` days, in gigabytes. */
const history = (used: readonly number[], totalGb = 256): ComputerDay[] =>
  used.map((value, index) => ({
    day: new Date(Date.parse(today) - (used.length - 1 - index) * 86_400_000)
      .toISOString()
      .slice(0, 10),
    usedBytes: value * gb,
    totalBytes: totalGb * gb,
  }));

const computer = (over: Partial<AskableComputer> = {}): AskableComputer => ({
  id: "11111111-1111-4111-8111-111111111111",
  name: "Mac Mini",
  platform: "macos",
  kind: "mini",
  alwaysOn: true,
  on: true,
  lastSeenAt: now.toISOString(),
  reading: {
    osVersion: "27.3",
    uptimeSeconds: 100,
    processorPercent: 5,
    memory: null,
    disk: disk(80),
    heat: null,
    battery: null,
    updates: [],
    copy: { set: true, lastAt: null },
    nohmi: { backupAt: null },
  },
  room: computerRoom(disk(80), [], today),
  storage: null,
  cleanup: null,
  can: [],
  wokenBy: null,
  days: [],
  actions: [],
  access: [],
  updateSince: null,
  ...over,
});
const lowRoom = computerRoom(disk(12), history([238, 240, 242, 244]), today);
const cleanup = {
  digest: "a".repeat(64),
  label: "old game backups",
  keeps: "Your world stays.",
  bytes: 23 * gb,
  files: [],
};
const ask = (computers: AskableComputer[], answers: Parameters<typeof computerQuestion>[1] = []) =>
  computerQuestion(computers, answers, now, today);

it("says sizes the way a computer does", () => {
  expect([900_000, 6.25 * gb, 34.6 * gb, 2_000 * gb, 1_995 * gb].map(byteWords)).toEqual([
    "1 MB",
    "6.3 GB",
    "35 GB",
    "2 TB",
    "2 TB",
  ]);
});

it("calls a computer off after five quiet minutes", () => {
  expect(isComputerOn(new Date(now.getTime() - 5 * 60_000), now)).toBe(true);
  expect(isComputerOn(new Date(now.getTime() - 5 * 60_000 - 1), now)).toBe(false);
  expect(isComputerOn(null, now)).toBe(false);
});

it("says when a disk fills up only when it is filling up", () => {
  // Two gigabytes a day with 40 left is 20 days, and 6.4 of them have to stay free.
  const filling = computerRoom(disk(40), history([210, 212, 214, 216]), today);
  expect(filling).toMatchObject({ fullOn: "2026-04-19", tightOn: "2026-04-15", low: false });
  expect(computerRoom(disk(40), history([216, 216, 216]), today).fullOn).toBeNull();
  // Two days are no pace.
  expect(computerRoom(disk(40), history([200, 216]), today).fullOn).toBeNull();
  // Slower than half a year is no promise either.
  expect(computerRoom(disk(40), history([215.9, 215.95, 216]), today).fullOn).toBeNull();
});

it("measures the pace after the last cleanup, not across it", () => {
  const room = computerRoom(disk(56), history([240, 244, 194, 196, 198, 200]), today);
  expect(room.fullOn).toBe("2026-04-27");
});

it("ignores a disk that was replaced and days over a month old", () => {
  expect(computerRoom(disk(40), history([1, 2, 3], 128), today).fullOn).toBeNull();
  const old = history([100, 150, 200]).map((day) => ({ ...day, day: `2025-${day.day.slice(5)}` }));
  expect(computerRoom(disk(40), old, today).fullOn).toBeNull();
});

it("is low when updates soon won't fit, but not on a big disk with one large download", () => {
  expect(lowRoom.low).toBe(true);
  expect(computerRoom(disk(12), [], today).low).toBe(true);
  expect(computerRoom(disk(500, 1_000), history([340, 420, 500], 1_000), today).low).toBe(false);
});

it("puts days in words", () => {
  expect(
    ["2026-03-30", "2026-03-31", "2026-04-02", "2026-05-10"].map((day) => roomDay(day, today)),
  ).toEqual(["today", "tomorrow", "Thursday", "May 10"]);
  expect(theComputer("Mac Mini")).toBe("the Mac Mini");
  expect(theComputer("Atlas")).toBe("Atlas");
});

it("says how the room is going in one line", () => {
  expect(roomSentence(computer({ room: lowRoom }), today)).toBe(
    "nohmi can’t update after Wednesday.",
  );
  expect(roomSentence(computer({ room: { ...lowRoom, tightOn: null } }), today)).toBe(
    "Too little for its next updates.",
  );
  // No history yet, so there is nothing to promise.
  expect(roomSentence(computer(), today)).toBeNull();
  const steady = computerRoom(disk(40), history([216, 216, 216]), today);
  expect(roomSentence(computer({ room: steady }), today)).toBe("Room for at least half a year.");
  expect(
    roomSentence(computer({ room: { ...lowRoom, low: false, fullOn: "2026-05-10" } }), today),
  ).toBe("Room until about May 10.");
  expect(roomSentence(computer({ room: null }), today)).toBeNull();
});

it("asks to clear an exact list when storage is low, and names what stays", () => {
  expect(ask([computer({ room: lowRoom, cleanup, can: ["clear"] })])).toMatchObject({
    title: "Clear 23 GB of old game backups?",
    detail:
      "12 GB is left and nohmi can’t update after Wednesday. Your world stays. These files can’t be brought back.",
    yes: "Clear 23 GB",
    no: "Keep them",
    files: true,
  });
  // A computer that may no longer clear anything can't be asked to.
  expect(ask([computer({ room: lowRoom, cleanup, can: ["wake"] })])).toMatchObject({
    kind: "room",
  });
});

it("doesn't ask about a computer that is off, or one that is already clearing", () => {
  expect(ask([computer({ room: lowRoom, cleanup, on: false })])).toBeNull();
  const action = {
    id: "22222222-2222-4222-8222-222222222222",
    computerId: computer().id,
    kind: "clear" as const,
    status: "running" as const,
    askedBy: null,
    label: null,
    bytes: null,
    reason: null,
    askedAt: now.toISOString(),
    finishedAt: null,
  };
  expect(ask([computer({ room: lowRoom, cleanup, actions: [action] })])).toBeNull();
});

it("leaves storage alone for two weeks after an answer", () => {
  const low = computer({ room: lowRoom });
  const id = `room:${low.id}`;
  expect(ask([low])).toMatchObject({ id, yes: "Add a task" });
  expect(ask([low], [{ id, at: new Date(now.getTime() - 13 * 86_400_000) }])).toBeNull();
  expect(ask([low], [{ id, at: new Date(now.getTime() - 15 * 86_400_000) }])).toMatchObject({ id });
});

it("puts what an app asks for first", () => {
  const asked = (kind: "restart" | "restart_nohmi" | "clear", extra = {}) => ({
    id: "22222222-2222-4222-8222-222222222222",
    computerId: computer().id,
    kind,
    status: "asked" as const,
    askedBy: "Claude",
    label: null,
    bytes: null,
    reason: null,
    askedAt: now.toISOString(),
    finishedAt: null,
    ...extra,
  });
  expect(ask([computer({ room: lowRoom, actions: [asked("restart")] })])).toMatchObject({
    title: "Restart the Mac Mini?",
    detail: "Claude is asking. nohmi goes with it for a few minutes.",
    yes: "Restart",
    no: "Not now",
  });
  expect(
    ask([computer({ actions: [asked("clear", { label: "old backups", bytes: 5 * gb })] })]),
  ).toMatchObject({ title: "Clear 5 GB of old backups?", yes: "Clear 5 GB", files: true });
});

it("asks about an update that waited two weeks, a missing copy and a silent computer, once each", () => {
  const reading = computer().reading;
  if (!reading) throw new Error("A reading is needed.");
  const update = computer({
    reading: { ...reading, updates: ["macOS 27.4"] },
    updateSince: "2026-03-10T00:00:00.000Z",
  });
  const first = ask([update]);
  expect(first).toMatchObject({ title: "Update the Mac Mini?", no: "Skip this one" });
  expect(ask([update], [{ id: first?.id ?? "", at: new Date(0) }])).toBeNull();
  expect(ask([{ ...update, updateSince: "2026-03-29T00:00:00.000Z" }])).toBeNull();
  expect(
    ask([computer({ reading: { ...reading, copy: { set: false, lastAt: null } } })]),
  ).toMatchObject({ title: "Set up a copy of the Mac Mini?", no: "It’s fine" });
  expect(ask([computer({ on: false, lastSeenAt: "2026-02-01T00:00:00.000Z" })])).toMatchObject({
    title: "Remove the Mac Mini?",
    detail: "nohmi hasn’t heard from it since February 1. You can add it again.",
  });
  expect(ask([computer()])).toBeNull();
});

it("opens with what is fine, what isn't and what it can't know", () => {
  const mac = computer();
  const pc = computer({ name: "Windows PC", platform: "windows", on: false });
  expect(computersSentence([mac, { ...mac, name: "MacBook" }, pc], today)).toEqual({
    title: "Your Macs are fine",
    detail: "The Windows PC is off or asleep, so nohmi can’t tell.",
    tone: "okay",
  });
  expect(computersSentence([mac], today)).toMatchObject({
    title: "The Mac Mini is fine",
    detail: "Nothing needs you.",
  });
  expect(computersSentence([mac, { ...pc, on: true }], today).title).toBe(
    "Your computers are fine",
  );
  expect(computersSentence([pc], today)).toMatchObject({
    title: "The Windows PC is off",
    tone: "fog",
  });
  expect(computersSentence([mac], today, ask([computer({ room: lowRoom })])).detail).toBe(
    "One thing to decide.",
  );
  const silent = { ...pc, lastSeenAt: null };
  expect(computersSentence([mac, silent], today).detail).toBe(
    "The Windows PC hasn’t reported yet.",
  );
  expect(computersSentence([silent], today)).toMatchObject({
    title: "Waiting to hear from it",
    detail: "The first numbers come as soon as the setup finishes.",
  });
  expect(computersSentence([pc, pc], today).title).toBe("They’re all off");
  expect(computersSentence([mac, pc, pc], today).detail).toBe(
    "2 are off or asleep, so nohmi can’t tell.",
  );
  expect(computersSentence([computer({ room: lowRoom })], today)).toEqual({
    title: "The Mac Mini is running out of room",
    detail: "12 GB free. nohmi can’t update after Wednesday.",
    tone: "tight",
  });
});

it("says what came of an action, and nothing while it is still going", () => {
  const result = (
    kind: Parameters<typeof actionQuestion>[0],
    status: "done" | "failed" | "running",
    bytes: number | null = null,
  ) => actionResult({ kind, status, bytes, label: "old backups" }, "MacBook");
  expect(result("wake", "done")).toBe("The MacBook woke up");
  expect(result("clear", "done", 23 * gb)).toBe("Cleared 23 GB on the MacBook");
  expect(result("clear", "done")).toBe("Cleared old backups on the MacBook");
  expect(result("restart", "failed")).toBe("The MacBook didn’t restart");
  expect(result("restart_nohmi", "running")).toBeNull();
  expect(actionQuestion("wake", "Atlas")).toBe("Wake Atlas?");
});

it("clears only a named list, and takes a list for nothing else", () => {
  expect(runComputerActionSchema.safeParse({ kind: "clear" }).success).toBe(false);
  expect(runComputerActionSchema.safeParse({ kind: "wake", digest: cleanup.digest }).success).toBe(
    false,
  );
  expect(runComputerActionSchema.safeParse({ kind: "clear", digest: cleanup.digest }).success).toBe(
    true,
  );
});

it("says how every action ended, by name", () => {
  const said = (kind: string, status: string, extra: object = {}) =>
    actionResult(
      { kind, status, bytes: null, label: null, ...extra } as Parameters<typeof actionResult>[0],
      "Mac Mini",
    );
  expect(said("clear", "done")).toMatch(/^Cleared files on /);
  expect(said("clear", "done", { label: "old backups" })).toMatch(/^Cleared old backups on /);
  expect(said("clear", "failed")).toMatch(/couldn’t clear the files$/);
  expect(said("wake", "failed")).toMatch(/didn’t wake up$/);
  expect(said("restart", "waiting")).toBeNull();
});
