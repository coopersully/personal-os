import type { FinanceOnboardingSnapshot } from "@personal-os/domain";
import { createFinanceApi, type FinanceRequest } from "./finances.js";

const snapshot: FinanceOnboardingSnapshot = {
  revision: 0,
  completedAt: null,
  existingAccess: false,
  source: { state: "missing", summary: "Add a source", recoveryHref: null },
  contextReview: "reviewed",
  questions: [],
  displayPreferences: { reviewed: false, summary: [] },
  automationChoice: null,
  manualVisibility: "auto",
  automation: {
    registrationCount: 0,
    authorizedRegistrationWithCadence: false,
    chatVerification: "pending",
    canSendChat: false,
    historyAvailable: true,
  },
};
it("uses owner-free durable setup endpoints and validates every response", async () => {
  const request = vi.fn().mockResolvedValue(snapshot);
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceOnboarding()).resolves.toEqual(snapshot);
  const save = {
    expectedRevision: 0,
    idempotencyKey: "save",
    answers: [{ questionId: "income", disposition: "unknown" as const }],
    displayPreferencesReviewed: true,
    automationChoice: "later" as const,
  };
  await api.saveFinanceOnboardingAnswers(save);
  const finish = {
    expectedRevision: 1,
    idempotencyKey: "finish",
    automationChoice: "later" as const,
  };
  await api.completeFinanceOnboarding(finish);
  expect(request.mock.calls).toEqual([
    ["/v1/finances/onboarding"],
    ["/v1/finances/onboarding/answers", { method: "POST", body: JSON.stringify(save) }],
    ["/v1/finances/onboarding/complete", { method: "POST", body: JSON.stringify(finish) }],
  ]);
  request.mockResolvedValue({ completedAt: "pretend" });
  await expect(api.getFinanceOnboarding()).rejects.toThrow();
  await expect(api.saveFinanceOnboardingAnswers(save)).rejects.toThrow();
  await expect(api.completeFinanceOnboarding(finish)).rejects.toThrow();
});

it("reads and confirms the guided setup draft through validated owner-free endpoints", async () => {
  const draft = {
    asOf: "2026-12-06",
    currencyCode: "USD",
    source: "ready",
    history: { months: 3 },
    verdict: { state: "unknown", reason: "no_payday" },
    pay: [],
    bills: [],
    notSpending: { items: [], transferCount: 0, cardPaymentCount: 0, refundCount: 0 },
    plan: {
      period: "monthly",
      incomeMonthlyCents: null,
      billsMonthlyCents: 0,
      flexibleMonthlyCents: null,
      basisMonths: 0,
      categories: [],
      setAsides: [],
    },
  };
  const request = vi.fn().mockResolvedValueOnce({ draft });
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceSetupDraft()).resolves.toEqual(draft);
  request.mockResolvedValueOnce({ draft, profileVersion: 2 });
  const input = { idempotencyKey: "setup-key-1", pay: [], bills: [] };
  await expect(api.confirmFinanceSetupDraft(input)).resolves.toEqual({
    draft,
    profileVersion: 2,
  });
  expect(request.mock.calls).toEqual([
    ["/v1/finances/setup/draft"],
    ["/v1/finances/setup/draft/confirm", { method: "POST", body: JSON.stringify(input) }],
  ]);
  request.mockResolvedValue({ draft: { ...draft, verdict: { state: "estimate" } } });
  await expect(api.getFinanceSetupDraft()).rejects.toThrow();
  await expect(
    api.confirmFinanceSetupDraft({ ...input, pay: [{ id: "x" }] } as never),
  ).rejects.toThrow();
});

it("adds a setup bill from a charge and validates the result", async () => {
  const draft = {
    asOf: "2026-12-06",
    currencyCode: "USD",
    source: "ready",
    history: { months: 3 },
    verdict: { state: "unknown", reason: "no_payday" },
    pay: [],
    bills: [],
    notSpending: { items: [], transferCount: 0, cardPaymentCount: 0, refundCount: 0 },
    plan: {
      period: "monthly",
      incomeMonthlyCents: null,
      billsMonthlyCents: 0,
      flexibleMonthlyCents: null,
      basisMonths: 0,
      categories: [],
      setAsides: [],
    },
  };
  const bill = {
    id: "00000000-0000-4000-8000-000000000011",
    revision: 1,
    name: "Gym",
    kind: "bill",
    amountCents: 4_500,
    cadence: "monthly",
    nextDate: "2027-01-03",
    status: "active",
  };
  const result = { bill, linkedCharges: 2, categoryName: "Fitness", restored: false, draft };
  const request = vi.fn().mockResolvedValueOnce(result);
  const api = createFinanceApi(request as unknown as FinanceRequest);
  const input = {
    idempotencyKey: "add-bill-1",
    transactionId: "00000000-0000-4000-8000-000000000012",
    cadence: "monthly" as const,
  };
  await expect(api.addFinanceSetupBill(input)).resolves.toEqual(result);
  expect(request.mock.calls).toEqual([
    ["/v1/finances/setup/draft/bills", { method: "POST", body: JSON.stringify(input) }],
  ]);
  request.mockResolvedValue({ ...result, linkedCharges: -1 });
  await expect(api.addFinanceSetupBill(input)).rejects.toThrow();
  await expect(
    api.addFinanceSetupBill({ ...input, cadence: "irregular" } as never),
  ).rejects.toThrow();
});

it("reads, scans and answers accounts found in Mail through validated endpoints", async () => {
  const find = {
    id: "00000000-0000-4000-8000-000000000021",
    revision: 1,
    institution: "Chase",
    kind: "credit_card",
    last4: "9911",
    sender: "alerts@chase.com",
    receivedAt: "2026-11-09T12:00:00.000Z",
    mailAccountId: "00000000-0000-4000-8000-000000000022",
    answer: null,
  };
  const scan = {
    id: "00000000-0000-4000-8000-000000000023",
    state: "running",
    startedAt: "2026-12-07T12:00:00.000Z",
    finishedAt: null,
    found: 1,
    mailboxes: [
      {
        mailAccountId: find.mailAccountId,
        provider: "google",
        address: "me@gmail.com",
        state: "running",
        examined: 340,
        capped: false,
        total: 1_200,
        failure: null,
      },
    ],
  };
  const accounts = { mailConnected: true, finds: [find], scan };
  const request = vi
    .fn()
    .mockResolvedValueOnce(accounts)
    .mockResolvedValueOnce(accounts)
    .mockResolvedValueOnce({ find: { ...find, revision: 2, answer: "closed" } });
  const api = createFinanceApi(request as unknown as FinanceRequest);
  await expect(api.getFinanceMailAccounts()).resolves.toEqual(accounts);
  await expect(api.scanFinanceMailAccounts()).resolves.toEqual(accounts);
  await expect(
    api.answerFinanceMailAccount(find.id, { revision: 1, answer: "closed" }),
  ).resolves.toEqual({ find: { ...find, revision: 2, answer: "closed" } });
  expect(request.mock.calls).toEqual([
    ["/v1/finances/setup/mail-accounts"],
    ["/v1/finances/setup/mail-accounts/scan", { method: "POST", body: "{}" }],
    [
      `/v1/finances/setup/mail-accounts/${find.id}/answer`,
      { method: "POST", body: JSON.stringify({ revision: 1, answer: "closed" }) },
    ],
  ]);
  request.mockResolvedValue({ mailConnected: true, finds: [{ ...find, text: "message" }], scan });
  await expect(api.getFinanceMailAccounts()).rejects.toThrow();
  await expect(
    api.answerFinanceMailAccount(find.id, { revision: 1, answer: "maybe" } as never),
  ).rejects.toThrow();
});
