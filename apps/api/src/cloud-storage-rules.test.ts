/** What nohmi asks about storage and what each account costs, without a provider or a database. */
import type { Database } from "@personal-os/database";
import type { CloudAccount, CloudChange } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { cloudCosts } from "./cloud-storage-costs.js";
import { cloudQuestions } from "./cloud-storage-questions.js";

const GB = 1024 ** 3;
const today = "2026-12-25";
const account = (over: Partial<CloudAccount> = {}): CloudAccount => ({
  id: "dropbox",
  provider: "dropbox",
  label: "sam@example.test",
  detail: "files",
  agentAccess: "off",
  grantedAccess: "off",
  status: "ready",
  readAt: `${today}T12:00:00.000Z`,
  readBy: null,
  names: null,
  totalBytes: 2048 * GB,
  totalIsGuess: false,
  usedBytes: 60 * GB,
  freeBytes: 1988 * GB,
  parts: [{ kind: "drive", bytes: 60 * GB }],
  outlook: { state: "roomy", fillsOn: null },
  history: [],
  lastChangedOn: "2026-03-20",
  cost: { amountCents: 1199, currency: "USD", cadence: "monthly" },
  ...over,
});
const icloud = account({ id: "icloud", provider: "icloud", freeBytes: 1300 * GB });
const google = account({
  id: "google",
  provider: "google",
  totalBytes: 200 * GB,
  freeBytes: 0,
  parts: [{ kind: "trash", bytes: 9 * GB }],
  outlook: { state: "full", fillsOn: null },
});
const ask = (accounts: CloudAccount[], over: Partial<Parameters<typeof cloudQuestions>[0]> = {}) =>
  cloudQuestions({ accounts, answers: [], changes: [], historyOf: () => [], today, ...over });

describe("cloudQuestions", () => {
  it("asks to empty a trash that would make room, once", () => {
    const [question] = ask([google]);
    expect(question).toMatchObject({
      kind: "empty_trash",
      title: "Empty 9 GB of trash?",
      reason: "Google is full, and files you already deleted still take up room.",
      url: "https://drive.google.com/drive/trash?authuser=sam%40example.test",
    });
    expect(ask([{ ...google, label: null }])[0]?.url).toBe("https://drive.google.com/drive/trash");
    expect(ask([{ ...google, parts: [{ kind: "trash", bytes: GB }] }])).toEqual([]);
    expect(ask([{ ...google, parts: [] }])).toEqual([]);
    expect(
      ask([google], { answers: [{ accountId: "google", kind: "empty_trash", costCents: null }] }),
    ).toEqual([]);
  });
  it("asks about a paid Dropbox only when it sits unused and fits elsewhere", () => {
    expect(ask([account(), icloud])[0]).toMatchObject({
      kind: "stop_paying",
      reason:
        "$11.99 a month for 60 GB, and nothing new since March 20. It all fits in iCloud. Copy your files there before you cancel.",
    });
    const yearly = { amountCents: 11_988, currency: "USD", cadence: "yearly" as const };
    expect(ask([account({ cost: yearly }), icloud])[0]?.reason).toContain("$119.88 a year");
    expect(ask([account()])).toEqual([]);
    expect(ask([account({ lastChangedOn: "2026-12-01" }), icloud])).toEqual([]);
    expect(ask([account({ cost: null }), icloud])).toEqual([]);
    expect(ask([account({ usedBytes: null }), icloud])).toEqual([]);
    expect(ask([account(), { ...icloud, freeBytes: null }])).toEqual([]);
  });
  it("goes by the size when it can’t see file names", () => {
    const quiet = account({ lastChangedOn: null });
    const history = (last: number) => () => [
      { day: "2026-05-01", usedBytes: 60 * GB },
      { day: today, usedBytes: last },
    ];
    expect(ask([quiet, icloud], { historyOf: history(60 * GB) })).toHaveLength(1);
    expect(ask([quiet, icloud], { historyOf: history(61 * GB) })).toEqual([]);
    expect(ask([quiet, icloud])).toEqual([]);
    expect(
      ask([quiet, icloud], { historyOf: () => [{ day: "2026-12-01", usedBytes: 60 * GB }] }),
    ).toEqual([]);
  });
  it("asks again after a no only when the price changes", () => {
    const answers = (costCents: number) => ({
      answers: [{ accountId: "dropbox", kind: "stop_paying" as const, costCents }],
    });
    expect(ask([account(), icloud], answers(1199))).toEqual([]);
    expect(ask([account(), icloud], answers(999))).toHaveLength(1);
  });
  it("puts an agent’s request first", () => {
    const file = {
      name: "copy.mov",
      size: GB,
      from: "/copy.mov",
      to: null,
      status: "asked" as const,
      problem: null,
    };
    const change = (over: Partial<CloudChange> = {}): CloudChange => ({
      id: "batch",
      accountId: "dropbox",
      provider: "dropbox",
      askedBy: "Claude",
      reason: "An exact copy.",
      status: "asked",
      canUndo: false,
      bytes: GB,
      createdAt: `${today}T12:00:00.000Z`,
      files: [file],
      ...over,
    });
    expect(ask([account(), icloud], { changes: [change()] })).toEqual([
      expect.objectContaining({
        kind: "clean_up",
        title: "Put copy.mov in the trash?",
        reason: "Claude: “An exact copy.” It frees 1 GB, and you can undo it for 30 days.",
        batchId: "batch",
      }),
    ]);
    const [many] = ask([account()], {
      changes: [change({ askedBy: null, files: [file, { ...file, name: "b.mov" }] })],
    });
    expect(many).toMatchObject({ title: "Put 2 files in the trash?" });
    expect(many?.reason).toMatch(/^An agent:/);
  });
});

describe("cloudCosts", () => {
  const charge = (over: object = {}) => ({
    merchant: "Dropbox",
    displayName: "Dropbox",
    cadence: "monthly",
    lastObservedDate: "2026-12-10",
    expectedAmount: 1199,
    sourceCurrencyCode: "USD",
    ...over,
  });
  const costs = async (charges: object[], accounts: CloudAccount[]) => {
    const where = vi.fn(async () => charges);
    const db = { select: () => ({ from: () => ({ where }) }) } as unknown as Database;
    return Object.fromEntries(await cloudCosts(db, "owner", accounts, today));
  };
  const apple = charge({ merchant: "Apple", displayName: "Apple", expectedAmount: 1088 });
  it("reads the price from a charge that still comes", async () => {
    expect(await costs([charge()], [account()])).toEqual({
      dropbox: { amountCents: 1199, currency: "USD", cadence: "monthly" },
    });
    expect(
      await costs([charge({ cadence: "yearly", lastObservedDate: "2026-01-10" })], [account()]),
    ).toMatchObject({ dropbox: { cadence: "yearly" } });
    expect(await costs([charge({ sourceCurrencyCode: null })], [account()])).toMatchObject({
      dropbox: { currency: "USD" },
    });
  });
  it("leaves out what it can’t be sure of", async () => {
    expect(await costs([], [])).toEqual({});
    expect(await costs([charge({ lastObservedDate: "2026-10-01" })], [account()])).toEqual({});
    expect(await costs([charge({ lastObservedDate: null })], [account()])).toEqual({});
    expect(await costs([charge(), charge()], [account()])).toEqual({});
    expect(await costs([charge()], [account(), account({ id: "second" })])).toEqual({});
    expect(await costs([charge({ expectedAmount: 0 })], [account()])).toEqual({});
  });
  it("takes Apple’s charge for iCloud only at the price of the plan", async () => {
    expect(await costs([apple], [icloud])).toMatchObject({ icloud: { amountCents: 1088 } });
    expect(await costs([apple], [{ ...icloud, totalIsGuess: true }])).toEqual({});
    expect(await costs([apple], [{ ...icloud, totalBytes: 50 * GB }])).toEqual({});
    expect(await costs([apple], [{ ...icloud, totalBytes: 7 * GB }])).toEqual({});
    const named = charge({ merchant: "Apple", displayName: "iCloud+", expectedAmount: 299 });
    expect(await costs([apple, named], [{ ...icloud, totalIsGuess: true }])).toMatchObject({
      icloud: { amountCents: 299 },
    });
  });
});
