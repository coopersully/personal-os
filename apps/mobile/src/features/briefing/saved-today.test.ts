import { todayGlanceSchema } from "@personal-os/domain";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ text: null as string | null, broken: false, writes: 0 }));
vi.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  File: class {
    get exists() {
      if (h.broken) throw new Error("unavailable");
      return h.text !== null;
    }
    textSync() {
      return h.text;
    }
    write(text: string) {
      h.writes++;
      if (h.broken) throw new Error("full");
      h.text = text;
    }
    delete() {
      h.text = null;
    }
  },
}));

const glance = todayGlanceSchema.parse({
  version: 1,
  verdict: { kind: "clear", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
  needsYou: [],
  checklist: [],
  nextEvent: null,
  money: null,
  handledCount: 0,
  sources: [],
  agentConnected: false,
  timeZone: "UTC",
  generatedAt: "2026-12-07T06:10:00.000Z",
});
/** A fresh start of the app: only the file is left. */
async function launch() {
  vi.resetModules();
  return import("./saved-today.ios");
}

beforeEach(() => {
  h.text = null;
  h.broken = false;
  h.writes = 0;
  vi.useFakeTimers({ now: new Date("2026-12-07T08:00:00Z") });
});

it("opens a saved day without rewriting it and still saves an updated check time", async () => {
  h.text = JSON.stringify({ owner: "a", savedAt: 5, glance });
  const app = await launch();
  const saved = app.readSavedToday("a");
  if (!saved) throw new Error("Missing saved day");
  app.saveToday("a", { glance: saved.glance, savedAt: saved.savedAt });
  expect(h.writes).toBe(0);
  app.saveToday("a", { glance: saved.glance, savedAt: 6 });
  expect(h.writes).toBe(1);
  expect((await launch()).readSavedToday("a")?.savedAt).toBe(6);
});

it("retries an interrupted save even when the next read has identical data", async () => {
  const app = await launch();
  h.broken = true;
  app.saveToday("a", { glance, savedAt: 5 });
  expect(h.text).toBeNull();
  h.broken = false;
  app.saveToday("a", { glance, savedAt: 5 });
  expect((await launch()).readSavedToday("a")?.glance).toEqual(glance);
});

it("ignores a cached day in a time zone the phone cannot read", async () => {
  h.text = JSON.stringify({ owner: "a", savedAt: 5, glance: { ...glance, timeZone: "Bad/Zone" } });
  const app = await launch();
  expect(app.readSavedToday("a")).toBeNull();
  app.saveToday("a", { glance, savedAt: 6 });
  expect((await launch()).readSavedToday("a")?.glance).toEqual(glance);
});

it("opens on what the same account last saw today, and never on another day's or account's", async () => {
  let app = await launch();
  expect(app.readSavedToday("a")).toBeNull();
  app.saveToday("a", { glance, savedAt: 5 });
  app = await launch();
  expect(app.readSavedToday("a")).toMatchObject({ glance: { version: 1 }, savedAt: 5 });
  expect(app.readSavedToday("b")).toBeNull();
  expect(app.readSavedToday(undefined)).toBeNull();
  vi.setSystemTime(new Date("2026-12-08T08:00:00Z"));
  expect(app.readSavedToday("a")).toBeNull();
});

it("replaces the last account's copy whole, and deletes it on sign-out", async () => {
  const app = await launch();
  const calendar = { today: {} as never, calendars: [] };
  app.saveToday("a", { calendar });
  // Events without a day to go with them are not worth a file.
  expect(h.text).toBeNull();
  app.saveToday("a", { glance, savedAt: 5 });
  app.saveToday("a", { calendar });
  expect(app.readSavedToday("a")?.calendar).toEqual(calendar);
  app.saveToday("b", { glance, savedAt: 6 });
  expect(app.readSavedToday("a")).toBeNull();
  expect(app.readSavedToday("b")?.calendar).toBeUndefined();
  app.forgetToday();
  app.forgetToday();
  expect(h.text).toBeNull();
  expect(app.readSavedToday("b")).toBeNull();
});

it("starts from the placeholder when the copy no longer fits or the file can't be used", async () => {
  h.text = "{";
  expect((await launch()).readSavedToday("a")).toBeNull();
  h.text = JSON.stringify({ owner: "a", savedAt: 5, glance: { version: 0 } });
  expect((await launch()).readSavedToday("a")).toBeNull();
  h.text = JSON.stringify({ owner: "a", savedAt: 5, glance, calendar: { today: { old: 1 } } });
  expect((await launch()).readSavedToday("a")).toEqual({ owner: "a", savedAt: 5, glance });
  h.broken = true;
  const app = await launch();
  expect(app.readSavedToday("a")).toBeNull();
  app.saveToday("a", { glance, savedAt: 5 });
  expect(app.readSavedToday("a")?.savedAt).toBe(5);
  expect(() => app.forgetToday()).not.toThrow();
});
