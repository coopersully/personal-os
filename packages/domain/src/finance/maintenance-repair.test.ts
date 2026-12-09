import { describe, expect, it } from "vitest";
import { financeBlockedRunRepair } from "./maintenance-repair.js";

const blocker = (code: string, recovery: string | null, message = `${code} message.`) => ({
  code,
  message,
  recovery,
});

describe("financeBlockedRunRepair", () => {
  it("leads with what the person can clear and counts the rest", () => {
    const repair = financeBlockedRunRepair([
      blocker("provider_retry", "retry"),
      blocker("bank_login", "reconnect", "Chase needs you to sign in again."),
      blocker("operator_fix", "operator"),
    ]);
    expect(repair.owner).toBe("you");
    expect(repair.title).toBe("Finance upkeep needs you");
    expect(repair.summary).toBe(
      "Chase needs you to sign in again. Reconnect the bank in Accounts so nohmi can keep your books. 2 more things are waiting too.",
    );
  });

  it("uses a named recovery as the action when it is not a known one", () => {
    expect(
      financeBlockedRunRepair([blocker("legacy", "Open Finances › History to confirm.")]).summary,
    ).toBe("legacy message. Open Finances › History to confirm.");
    expect(financeBlockedRunRepair([blocker("legacy", null)]).summary).toBe(
      "legacy message. Open Finances to clear it.",
    );
  });

  it("names operator and nohmi-owned repairs without asking the person", () => {
    expect(financeBlockedRunRepair([blocker("op", "operator")])).toEqual({
      owner: "operator",
      title: "Finance upkeep paused",
      summary: "op message. This needs a fix on nohmi's side; nothing is lost while it waits.",
    });
    const waiting = financeBlockedRunRepair([blocker("a", "wait"), blocker("b", "retry")]);
    expect(waiting.owner).toBe("nohmi");
    expect(waiting.summary).toBe(
      "a message. nohmi will retry on its own. 1 more thing is waiting too.",
    );
  });

  it("still explains itself with no blockers", () => {
    expect(financeBlockedRunRepair([])).toEqual({
      owner: "nohmi",
      title: "Finance upkeep paused",
      summary: "nohmi paused upkeep and will try again on its next run.",
    });
  });
});
