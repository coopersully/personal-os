import { beforeEach, expect, it, vi } from "vitest";
import {
  hasLeftSetup,
  leaveSetup,
  shouldOpenFinanceSetup,
  shouldOpenSetup,
} from "./first-setup-memory";

const h = vi.hoisted(() => ({ stored: new Map<string, string>(), broken: false }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => h.stored.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    if (h.broken) throw new Error("Keychain unavailable");
    h.stored.set(key, value);
  },
}));
const api = {
  getTodaySetup: vi.fn(),
  getFinanceOnboarding: vi.fn(),
  updateAccountSetup: vi.fn(),
  recordTodaySetupStep: vi.fn(),
};
const accept = vi.fn();
const session = {
  epoch: () => 1,
  acceptUserUpdate: accept,
  api: () => api,
} as unknown as Parameters<typeof shouldOpenSetup>[0];
beforeEach(() => {
  vi.resetAllMocks();
  h.stored.clear();
  h.broken = false;
  api.updateAccountSetup.mockResolvedValue({ id: "saved" });
  api.recordTodaySetupStep.mockResolvedValue({});
  api.getTodaySetup.mockResolvedValue({ status: "not_started", workspaceSetUp: false });
});

it("opens for a new account, and resumes on this phone once something is connected", async () => {
  expect(await shouldOpenSetup(session, "new")).toBe(true);
  api.getTodaySetup.mockResolvedValue({ status: "seen", workspaceSetUp: true });
  expect(await shouldOpenSetup(session, "new")).toBe(true);
  h.broken = true;
  h.stored.clear();
  api.getTodaySetup.mockResolvedValue({ status: "not_started", workspaceSetUp: false });
  expect(await shouldOpenSetup(session, "new")).toBe(true);
});

it.each([
  ["something is connected", { status: "not_started", workspaceSetUp: true }],
  ["Today's questions were seen", { status: "seen", workspaceSetUp: false }],
  ["Today's questions were answered", { status: "completed", workspaceSetUp: true }],
  ["it could not be checked", { status: "not_started", workspaceSetUp: null }],
])("stays away from an account already in use: %s", async (_, today) => {
  api.getTodaySetup.mockResolvedValue(today);
  expect(await shouldOpenSetup(session, "existing")).toBe(false);
  expect(h.stored.size).toBe(0);
  expect(api.updateAccountSetup).not.toHaveBeenCalled();
});

it("leaves for good when the account can't be reached, and tells it at the next launch", async () => {
  api.updateAccountSetup.mockRejectedValue(new Error("offline"));
  expect(hasLeftSetup("offline")).toBe(false);
  await leaveSetup(session, "offline", "dismiss", async () => undefined);
  expect(hasLeftSetup("offline")).toBe(true);
  expect(await shouldOpenSetup(session, "offline")).toBe(false);
  api.updateAccountSetup.mockResolvedValue({ id: "saved" });
  expect(await shouldOpenSetup(session, "offline")).toBe(false);
  await vi.waitFor(() => expect(accept).toHaveBeenCalledWith({ id: "saved" }, 1));
  expect(api.updateAccountSetup).toHaveBeenLastCalledWith({ action: "dismiss" });
  expect(api.recordTodaySetupStep).not.toHaveBeenCalled();
});

it("leaves even when neither the phone nor Today can save it", async () => {
  h.broken = true;
  api.recordTodaySetupStep.mockRejectedValue(new Error("offline"));
  await leaveSetup(session, "owner", "complete", async () => ["mail"]);
  expect(api.updateAccountSetup).toHaveBeenLastCalledWith({ action: "complete" });
});

it("treats a damaged note as none", async () => {
  h.stored.set("personal-os.mobile.first-setup.v1.owner", "{");
  expect(await shouldOpenSetup(session, "owner")).toBe(true);
});

it("opens Finances' own setup once, only while no bank is linked", async () => {
  const onboarding = { completedAt: null, existingAccess: false, source: { state: "missing" } };
  for (const other of [
    { ...onboarding, completedAt: "2026-03-01T12:00:00Z" },
    { ...onboarding, existingAccess: true },
    { ...onboarding, source: { state: "usable" } },
  ]) {
    api.getFinanceOnboarding.mockResolvedValue(other);
    expect(await shouldOpenFinanceSetup(session, "money")).toBe(false);
  }
  api.getFinanceOnboarding.mockResolvedValue(onboarding);
  expect(await shouldOpenFinanceSetup(session, "money")).toBe(true);
  expect(await shouldOpenFinanceSetup(session, "money")).toBe(false);
});
