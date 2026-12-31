import { expect, it, vi } from "vitest";
import { accountLine, arrivals, remindersLine, type Sources, toDos } from "./sources";

vi.mock("react-native", () => ({ AppState: {} }));
vi.mock("../auth/context", () => ({ useAuth: () => ({}) }));
vi.mock("./reminders", () => ({ useRemindersCopy: () => null }));

const account = (change: object) => ({
  provider: "google",
  label: "Google",
  email: null,
  mailEnabled: true,
  calendarEnabled: false,
  lastSyncedAt: null,
  ...change,
});
const sources = (accounts: object[] | undefined, banks?: object[], copy?: object) =>
  ({
    connectors: { data: accounts },
    banks: { data: banks },
    reminders: copy ? { copy } : null,
  }) as unknown as Sources;

it("names an account by its email, or its label without one", () => {
  expect(accountLine(account({}) as never)).toBe("Google, loading");
  expect(
    accountLine(account({ email: "sam@example.test", lastSyncedAt: "2026-12-30" }) as never),
  ).toBe("sam@example.test, up to date");
});

it("says how far the Reminders copy is, in the person's words", () => {
  expect(remindersLine({ status: "idle" })).toMatch(/from this iPhone/);
  expect(remindersLine({ status: "reading" })).toBe("Reading your reminders…");
  expect(remindersLine({ status: "copying", done: 3, total: 9 })).toBe("3 of 9 copied");
  expect(remindersLine({ status: "copied", total: 1 })).toBe("1 to-do in Tasks");
  expect(remindersLine({ status: "copied", total: 0 })).toBe("No open to-dos to copy");
  expect(remindersLine({ status: "denied" })).toMatch(/iOS Settings/);
  expect(remindersLine({ status: "failed", done: 1, total: 2 } as never)).toMatch(/Try again/);
  expect(toDos(12)).toBe("12 to-dos");
});

it("counts nothing as in before it is", () => {
  const kept = ["mail", "calendar", "tasks", "finances"] as const;
  expect(arrivals(sources(undefined), kept).map(({ note }) => note)).toEqual([
    null,
    null,
    null,
    null,
  ]);
  const synced = account({ calendarEnabled: true, lastSyncedAt: "2026-12-30" });
  expect(
    arrivals(sources([synced], [{}, {}], { status: "copied", total: 4 }), kept).map(
      ({ note, has }) => [note, has],
    ),
  ).toEqual([
    ["Mail is in", true],
    ["Events are in", true],
    ["4 to-dos", true],
    ["2 accounts", true],
  ]);
  // One account still loading means the mail isn't all there.
  expect(
    arrivals(sources([synced, account({})], [{}], { status: "copied", total: 0 }), kept).map(
      ({ note }) => note,
    ),
  ).toEqual(["Loading", "Events are in", null, "1 account"]);
});
