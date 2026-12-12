import type { MailRule, MailRulePreview } from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";
import type { DecisionOutcome } from "./finance-decision.js";

export async function readMailDecisions(api: Pick<PersonalOsApiClient, "listMailRules">) {
  return (await api.listMailRules()).filter(
    (rule) => !rule.enabled && rule.declinedVersion !== rule.version,
  );
}

export async function applyMailDecision(
  api: Pick<PersonalOsApiClient, "activateMailRule" | "declineMailRule" | "listMailRules">,
  rule: MailRule,
  preview: MailRulePreview | undefined,
  side: "accept" | "decline",
): Promise<DecisionOutcome> {
  if (
    side === "accept" &&
    (!preview || preview.ruleId !== rule.id || preview.ruleVersion !== rule.version)
  )
    return "stale";
  try {
    if (side === "accept" && preview) {
      await api.activateMailRule(rule.id, {
        expectedVersion: rule.version,
        expectedCandidateIds: preview.candidates.map((c) => c.id),
        expectedPreviewFingerprint: preview.fingerprint,
        expectedPreviewedAt: preview.previewedAt,
      });
    } else await api.declineMailRule(rule.id, rule.version);
  } catch {
    // A lost response may follow a committed rule transition.
  }
  try {
    const fresh = (await api.listMailRules()).find((record) => record.id === rule.id);
    if (!fresh) return "stale";
    if (
      fresh.version === rule.version + 1 &&
      (side === "accept"
        ? fresh.enabled && fresh.policy === "approved_rule"
        : !fresh.enabled && fresh.declinedVersion === fresh.version)
    )
      return "applied";
    return fresh.version === rule.version ? "unconfirmed" : "stale";
  } catch {
    return "unconfirmed";
  }
}
