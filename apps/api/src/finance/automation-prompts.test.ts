import { createHash } from "node:crypto";
import { financeMaintenanceInputSchema } from "@personal-os/domain";
import {
  financeInstructionSteps,
  renderFinanceAutomationPrompt,
  renderFinanceHostInstructions,
} from "./automation-prompts.js";

describe("issued Finance automation prompts", () => {
  it("keeps each internal schedule identity in current supported maintenance instructions", () => {
    const first = "11111111-1111-4111-8111-111111111111";
    const second = "22222222-2222-4222-8222-222222222222";
    for (const hostSurface of ["codex_desktop", "claude_code_routine"] as const) {
      const a = renderFinanceHostInstructions({ id: first, hostSurface });
      const b = renderFinanceHostInstructions({ id: second, hostSurface });
      expect(a).toContain(first);
      expect(a).not.toContain(second);
      expect(b).toContain(second);
      expect(b).not.toContain(first);
      expect(a).toContain("maintain_finances");
      expect(a).toContain(
        "unless nohmi confirms current review bypass and your live finances:write and finances:execute scopes",
      );
      expect(a).toContain("If authority expires or evidence changes, stop");
      expect(a).toContain("Report the actual approver");
      expect(a).toContain("obtain the required owner approval");
      expect(a).toContain("not a credential");
      expect(a).not.toContain("send_finance_message");
    }
  });
});

it.each(["codex_desktop", "claude_code_routine"] as const)(
  "issues schema-valid maintenance commands and follows blocked recovery for %s",
  (hostSurface) => {
    const scheduleId = "11111111-1111-4111-8111-111111111111";
    const runId = "22222222-2222-4222-8222-222222222222";
    const continuationId = "33333333-3333-4333-8333-333333333333";
    const text = renderFinanceHostInstructions({ id: scheduleId, hostSurface });
    const commands = [...text.matchAll(/maintain_finances (\{[^}]+\})/g)].map((match) =>
      financeMaintenanceInputSchema.parse(
        JSON.parse(
          (match[1] ?? "")
            .replace("<returned run ID>", runId)
            .replace("<continuation ID>", continuationId),
        ),
      ),
    );
    expect(commands).toEqual([
      { operation: "continue", continuationId, automationScheduleId: scheduleId },
      { operation: "start", automationScheduleId: scheduleId, scope: { type: "all_outstanding" } },
      { operation: "resume", runId },
    ]);
    expect(text).toContain("If nextAction names get_finance_status, read its exact scope instead");
    expect(text).toContain("Do not repeatedly resume unchanged blocked work");
    expect(text).toContain("Never invent or rebind original-host authority");
    expect(text).not.toContain("then resume the returned run ID");
    expect(financeMaintenanceInputSchema.safeParse({ operation: "start", runId }).success).toBe(
      false,
    );
  },
);

it("makes scheduled-only continuation latency and server-owned slots explicit", () => {
  const text = renderFinanceHostInstructions({
    id: "schedule",
    hostSurface: "claude_code_routine",
    trigger: { type: "scheduled", localTimes: ["08:00", "20:00"], timeZone: "America/New_York" },
  });
  expect(text).toContain("08:00 and 20:00 in America/New_York");
  expect(text).toContain("do not submit nextExpectedAt");
  expect(text).toContain("No API trigger or trigger bearer is required");
  expect(text).toContain("wait for the next scheduled invocation");
});

it("issues a stable fail-closed bootstrap that fetches current API-owned instructions every invocation", () => {
  const text = renderFinanceAutomationPrompt({ id: "schedule" });
  expect(text).toContain("load_finance_host_instructions");
  expect(text).toContain("acknowledge_finance_host_instructions");
  expect(text).toContain("do not use cached workflow instructions");
  expect(text).not.toContain("maintain_finances");
});

it("keeps maintained-month triage separate from historical counts and uses exact approval cards", () => {
  const text = renderFinanceHostInstructions({
    id: "11111111-1111-4111-8111-111111111111",
    hostSurface: "codex_desktop",
  });
  for (const required of [
    "get_finance_attention",
    "opening position",
    "historical",
    "budget_start_preview",
    "publish_finance_chat_card",
    "not owner approval",
    "one coherent question",
  ])
    expect(text).toContain(required);
});
it("consumes independent monthly work even when the historical run stays blocked", () => {
  const text = renderFinanceHostInstructions({
    id: "schedule",
    hostSurface: "claude_code_routine",
  });
  expect(text).toContain("monthlyWork");
  expect(text).toContain("even if the retained run is blocked");
});
it("loads the profile, goals and playbook before financial work and records stated facts", () => {
  for (const hostSurface of ["codex_desktop", "claude_code_routine"] as const) {
    const text = renderFinanceHostInstructions({ id: "schedule", hostSurface });
    expect(text).toContain(
      "read get_financial_profile, list_finance_goals and get_finance_playbook",
    );
    expect(text).toContain("standing constraints");
    expect(text).toContain("record it with update_financial_profile");
    expect(text).toContain("Recorded facts never grant permission");
    expect(text.length).toBeLessThan(20_000);
  }
});

describe("Finance instruction steps", () => {
  // SHA-256 of the text served before the pack was split into steps (version 5). Splitting must
  // not change a byte; a deliberate wording change bumps FINANCE_HOST_INSTRUCTION_VERSION and
  // these hashes together.
  const before = {
    codex: "66c939e055ac2933f8def99fac4c02566c7771c8e83e680f48c681ae279e1e40",
    claudeScheduled: "afd3ae9d38044e40d587001cd1684e0ef4e31bd40a2646f6be4b22b0b04c819c",
    claudeEvent: "73f93bf9caf722e418c8abfcacf4c0703d47d64bb2b5d2b12e48467de0e5a018",
  };
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");

  it("renders exactly the instructions served before the split", () => {
    expect(
      sha(renderFinanceHostInstructions({ id: "sched-1", hostSurface: "codex_desktop" })),
    ).toBe(before.codex);
    expect(
      sha(
        renderFinanceHostInstructions({
          id: "sched-2",
          hostSurface: "claude_code_routine",
          trigger: {
            type: "scheduled",
            localTimes: ["08:00", "20:00"],
            timeZone: "America/New_York",
          } as never,
        }),
      ),
    ).toBe(before.claudeScheduled);
    expect(
      sha(
        renderFinanceHostInstructions({
          id: "sched-3",
          hostSurface: "claude_code_routine",
          trigger: { type: "event" } as never,
        }),
      ),
    ).toBe(before.claudeEvent);
  });

  it("keeps eight ordered, titled steps with distinct ids", () => {
    expect(financeInstructionSteps.map((step) => step.id)).toEqual([
      "chat",
      "connection",
      "maintenance",
      "context",
      "monthly",
      "budget",
      "inbox",
      "report",
    ]);
    for (const step of financeInstructionSteps) {
      expect(step.title.length).toBeGreaterThan(0);
      expect(step.text({ id: "x", observation: "y" }).trim()).toBe(
        step.text({ id: "x", observation: "y" }),
      );
    }
  });
});
