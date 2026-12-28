import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type FinanceSetupVerdict, projectFinanceGlanceVerdict } from "@personal-os/domain";
import { describe, expect, it } from "vitest";

// The Finances widgets and Siri word the glance in Swift, which this host cannot run; these checks
// read the sources so they say the same thing as the app about the same day.
const shared = join(__dirname, "../../../targets/widgets/_shared");
const glance = readFileSync(join(shared, "FinanceGlance.swift"), "utf8");
const session = readFileSync(join(shared, "FinanceGlanceSession.swift"), "utf8");

describe("Finances widgets and Siri while a paycheck is late", () => {
  // The glance runs to today for as long as a due paycheck has not shown up.
  const today = "2026-12-14";
  const waiting = projectFinanceGlanceVerdict({
    asOf: today,
    setUp: true,
    reconnectInstitutions: [],
    leftToSpend: {
      source: "ready",
      currencyCode: "USD",
      verdict: {
        state: "estimate",
        amountCents: 31_000,
        untilDate: today,
        waitingForPay: true,
        balanceCents: 31_000,
        billsBeforePaydayCents: 0,
        billsBeforePaydayCount: 0,
        cardBalancesExcluded: false,
        assumptions: [],
      } as FinanceSetupVerdict,
    },
  });

  it("never calls the money left today's allowance", () => {
    expect(waiting.leftToSpend?.untilDate).toBe(today);
    const words = waiting.reason?.replace("$310 left ", "");
    expect(words).toBe("until your paycheck arrives");
    const phrase = glance.slice(glance.indexOf("static func untilPhrase("));
    expect(phrase.slice(0, phrase.indexOf("\n  }"))).toContain(`$0 == "today" ? "${words}"`);
  });

  it("never says the next payday is today", () => {
    const payday = session.slice(session.indexOf("var payday: String"));
    expect(payday.slice(0, payday.indexOf("\n  }"))).toMatch(
      /if day == "today" \{\s+return dated\("Your paycheck is due but hasn\\u\{2019\}t shown up yet\."\)/,
    );
  });
});
