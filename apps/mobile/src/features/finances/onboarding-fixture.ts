import type { FinanceOnboardingSnapshot } from "@personal-os/domain";

/** A completed workspace with a selectable manual entry preference and connection count. */
export function onboardingFixture(
  manualVisibility: FinanceOnboardingSnapshot["manualVisibility"] = "auto",
  registrationCount = 0,
): FinanceOnboardingSnapshot {
  return {
    revision: 1,
    completedAt: "2026-12-01T12:00:00Z",
    existingAccess: false,
    source: { state: "usable", summary: "Accounts linked.", recoveryHref: null },
    contextReview: "reviewed",
    questions: [],
    displayPreferences: { reviewed: true, summary: [] },
    automationChoice: "later",
    manualVisibility,
    automation: {
      registrationCount,
      authorizedRegistrationWithCadence: false,
      chatVerification: "unavailable",
      canSendChat: false,
      historyAvailable: false,
    },
  };
}
