import { expect, it } from "vitest";
import { financeRegistrationIntent } from "./finance-registration-intent.js";

it("recovers one registration through differently ordered forms without consuming a later retry", () => {
  const client = {};
  const trigger = {
    type: "recurring" as const,
    recurrence: { type: "interval" as const, everyMinutes: 15, timeZone: "America/New_York" },
  };
  const first = {
    tenantAuthorizationConnectionId: "00000000-0000-4000-8000-000000000001",
    hostSurface: "codex_desktop" as const,
    requestedScopes: ["finances:maintain" as const],
    label: "Bills",
    trigger,
  };
  const second = {
    label: " Bills ",
    trigger,
    hostSurface: first.hostSurface,
    tenantAuthorizationConnectionId: first.tenantAuthorizationConnectionId,
    requestedScopes: first.requestedScopes,
  };
  const start = financeRegistrationIntent(client, "a", first, () => "one");
  const retry = financeRegistrationIntent(client, "a", second, () => "two");
  expect(start.input).toEqual(retry.input);
  expect(financeRegistrationIntent(client, "b", second, () => "three").input.registrationId).toBe(
    "three",
  );
  retry.settle();
  expect(financeRegistrationIntent(client, "a", second, () => "four").input.registrationId).toBe(
    "four",
  );
  start.settle();
  expect(financeRegistrationIntent(client, "a", first, () => "five").input.registrationId).toBe(
    "four",
  );
});
