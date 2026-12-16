import type { MailSetupContext } from "@personal-os/domain";
import { mailAgentAccessReadiness } from "./agent-access.js";

function accountsReadiness(statuses: string[]) {
  const setup = {
    accounts: statuses.map((syncStatus, index) => ({
      email: `${index}@example.com`,
      label: String(index),
      syncStatus,
    })),
    automation: { pendingCount: 0, inProgressCount: 0, reconciliationCount: 0, failedCount: 0 },
  } as unknown as MailSetupContext;
  return mailAgentAccessReadiness({
    hosts: { data: [], state: "ready" },
    profile: { data: undefined, state: "ready" },
    rules: { data: [], state: "ready" },
    setup: { data: setup, state: "ready" },
  })[0]?.description;
}

it("omits reconnect guidance when every Mail account is healthy", () => {
  expect(accountsReadiness(["ok", "ok"])).toBe("2 connected · 0@example.com and 1@example.com");
  expect(accountsReadiness(["error"])).toBe("1 connected · 0@example.com · 1 needs reconnect");
});

it("uses plural recovery guidance for several failing Mail accounts", () => {
  const account = (email: string | null, label: string, syncStatus: string) => ({
    email,
    label,
    syncStatus,
  });
  const setup = {
    accounts: [
      account("a@example.com", "A", "error"),
      account(null, "iCloud", "error"),
      account("c@example.com", "C", "ok"),
    ],
    automation: { pendingCount: 0, inProgressCount: 0, reconciliationCount: 0, failedCount: 0 },
  } as unknown as MailSetupContext;
  const [accounts] = mailAgentAccessReadiness({
    hosts: { data: [], state: "ready" },
    profile: { data: undefined, state: "ready" },
    rules: { data: [], state: "ready" },
    setup: { data: setup, state: "ready" },
  });
  expect(accounts?.description).toBe("3 connected · a@example.com, iCloud +1 · 2 need reconnect");
});
