import type { ConnectorCapabilitySync, FinanceSynchronization } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  bankStatus,
  mailCalendarReady,
  nextRequiredStep,
  providerServices,
  setupPath,
} from "./setup-progress";

const at = "2026-12-01T12:00:00.000Z";
const capability: ConnectorCapabilitySync = {
  lastAttemptAt: at,
  lastSyncedAt: at,
  failureCount: 0,
  errorCode: null,
  errorCategory: null,
  status: null,
  health: { message: null, nextSyncAt: null, recovery: null, state: "ready" },
};
const synchronization: FinanceSynchronization = {
  failureCode: null,
  failureCount: 0,
  lastAttemptAt: at,
  lastSuccessAt: at,
  message: null,
  nextRetryAt: null,
  recovery: null,
  state: "current",
};

it("preserves the original workspace-dependent steps and verifies identity before mail", () => {
  expect(setupPath(["finances"], false)).toContain("verify_email");
  expect(setupPath(["tasks"], false)).toEqual(["welcome", "workspaces", "ready", "verify_phone"]);
  expect(setupPath(["finances", "mail"], false)).toEqual([
    "welcome",
    "workspaces",
    "verify_email",
    "accounts",
    "finances",
    "ready",
    "verify_phone",
  ]);
  expect(setupPath(["calendar"], true)).toEqual([
    "welcome",
    "workspaces",
    "accounts",
    "ready",
    "verify_phone",
  ]);
});
it("opens agent setup and allows completion with phone verification still optional", () => {
  const steps = ["ready", "verify_phone"] as const;
  expect(nextRequiredStep([...steps], { ready: false, verify_phone: false })).toBe("ready");
  expect(nextRequiredStep([...steps], { ready: true, verify_phone: false })).toBeUndefined();
});
it("uses independent sync evidence for each enabled service", () => {
  const account = { mailEnabled: true, calendarEnabled: true, capabilities: { mail: capability } };
  expect(providerServices(account).map((s) => s.verified)).toEqual([true, false]);
  expect(
    providerServices({
      ...account,
      calendarEnabled: false,
      capabilities: { mail: { ...capability, lastSyncedAt: null } },
    })[0]?.verified,
  ).toBe(false);
  expect(providerServices({ ...account, mailEnabled: false, calendarEnabled: false })).toEqual([]);
});
it("requires a current Plaid sync and respects reconnect status", () => {
  const bank = { status: "connected" as const, synchronization, lastSyncedAt: at };
  expect(bankStatus(bank).verified).toBe(true);
  expect(bankStatus({ ...bank, status: "needs_reauth" }).verified).toBe(false);
  expect(bankStatus({ ...bank, lastSyncedAt: null }).verified).toBe(false);
  expect(
    bankStatus({ ...bank, synchronization: { ...synchronization, state: "retrying" } }).verified,
  ).toBe(false);
});

it("accepts a single provider or split accounts when the selected services have synced", () => {
  const both = {
    health: capability.health,
    mailEnabled: true,
    calendarEnabled: true,
    capabilities: { mail: capability, calendar: capability },
  };
  const mail = { ...both, calendarEnabled: false };
  const calendar = { ...both, mailEnabled: false };
  expect(mailCalendarReady([both], ["mail", "calendar"])).toBe(true);
  expect(mailCalendarReady([mail, calendar], ["mail", "calendar"])).toBe(true);
  expect(mailCalendarReady([mail], ["mail", "calendar"])).toBe(false);
  expect(mailCalendarReady([{ ...both, capabilities: { mail: capability } }], ["calendar"])).toBe(
    false,
  );
});
