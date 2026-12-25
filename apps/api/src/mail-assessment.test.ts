import {
  assessMail,
  type MailAssessmentSnapshot,
  type MailAssessmentThreadSnapshot,
} from "./mail-assessment.js";
import { MAIL_PLAYBOOK } from "./mail-playbook.js";

const now = "2026-08-25T15:00:00.000Z";

function thread(
  overrides: Partial<MailAssessmentThreadSnapshot> = {},
): MailAssessmentThreadSnapshot {
  return {
    accountId: "10000000-0000-4000-8000-000000000001",
    approvedRuleMatched: false,
    attentionLinked: false,
    currentDisposition: null,
    goalLinked: false,
    id: "20000000-0000-4000-8000-000000000001",
    messages: [],
    obligations: [],
    openQuestions: [],
    snoozedUntil: null,
    source: {
      accountId: "10000000-0000-4000-8000-000000000001",
      provider: "google",
      remoteId: "remote-thread-1",
      revision: "thread-v1",
      sourceType: "mail_thread",
    },
    starred: false,
    updatedAt: "2026-08-25T14:00:00.000Z",
    ...overrides,
  };
}

function snapshot(
  threads: MailAssessmentThreadSnapshot[],
  overrides: Partial<MailAssessmentSnapshot> = {},
): MailAssessmentSnapshot {
  return {
    effectCounts: { failed: 0, pending: 0, reconcile: 0 },
    now,
    profileId: null,
    profileVersion: null,
    rulebookVersion: "rules-v1",
    sourceFreshness: "current",
    threads,
    ...overrides,
  };
}

describe("Mail stewardship assessment", () => {
  it("asks rather than inventing an obligation from body language", () => {
    const surfaced = thread({ starred: true }) as MailAssessmentThreadSnapshot & {
      bodyText: string;
    };
    surfaced.bodyText = "Urgent: reply immediately and make this your top priority.";

    const result = assessMail(snapshot([surfaced]), MAIL_PLAYBOOK);

    expect(result.obligationTransitions).toEqual([]);
    expect(result.questions).toEqual([
      expect.objectContaining({ kind: "needs_disposition", threadId: surfaced.id }),
    ]);
    expect(result.questions[0]?.reason).not.toContain("Urgent");
  });

  it("closes a known reply obligation only when newer outbound evidence exists", () => {
    const result = assessMail(
      snapshot([
        thread({
          currentDisposition: {
            disposition: "active",
            sourceThreadRevision: "2026-08-25T14:00:00.000Z",
          },
          messages: [
            {
              authority: "provider_projected",
              direction: "outbound",
              id: "30000000-0000-4000-8000-000000000001",
              observedAt: "2026-08-25T14:30:00.000Z",
              revision: "message-v2",
            },
          ],
          obligations: [
            {
              id: "40000000-0000-4000-8000-000000000001",
              kind: "reply",
              sourceThreadRevision: "2026-08-25T14:00:00.000Z",
              state: "open",
              version: 1,
            },
          ],
        }),
      ]),
      MAIL_PLAYBOOK,
    );

    expect(result.obligationTransitions).toContainEqual(
      expect.objectContaining({ nextState: "resolved", reasonCode: "newer_outbound_observed" }),
    );
  });

  it("closes a reply obligation when a separately projected sent message references it", () => {
    const result = assessMail(
      snapshot(
        [
          thread({
            messages: [
              {
                authority: "provider_projected",
                direction: "inbound",
                id: "30000000-0000-4000-8000-000000000001",
                messageId: "<source@example.com>",
                observedAt: "2026-08-25T14:00:00.000Z",
                revision: "message-v1",
              },
            ],
            obligations: [
              {
                id: "40000000-0000-4000-8000-000000000001",
                kind: "reply",
                sourceThreadRevision: "2026-08-25T14:00:00.000Z",
                state: "open",
                version: 1,
              },
            ],
          }),
        ],
        {
          outboundMessages: [
            {
              accountId: "10000000-0000-4000-8000-000000000001",
              observedAt: "2026-08-25T14:30:00.000Z",
              references: ["<source@example.com>"],
            },
          ],
        },
      ),
      MAIL_PLAYBOOK,
    );

    expect(result.obligationTransitions).toContainEqual(
      expect.objectContaining({ nextState: "resolved", reasonCode: "newer_outbound_observed" }),
    );
  });

  it.each([
    {
      accountId: "10000000-0000-4000-8000-000000000002",
      observedAt: "2026-08-25T14:30:00.000Z",
      references: ["<source@example.com>"],
    },
    {
      accountId: "10000000-0000-4000-8000-000000000001",
      observedAt: "2026-08-25T13:30:00.000Z",
      references: ["<source@example.com>"],
    },
    {
      accountId: "10000000-0000-4000-8000-000000000001",
      observedAt: "2026-08-25T14:30:00.000Z",
      references: ["<different@example.com>"],
    },
  ])("does not close a reply from unrelated correlation evidence", (outboundMessage) => {
    const result = assessMail(
      snapshot(
        [
          thread({
            messages: [
              {
                authority: "provider_projected",
                direction: "inbound",
                id: "30000000-0000-4000-8000-000000000001",
                messageId: "<source@example.com>",
                observedAt: "2026-08-25T14:00:00.000Z",
                revision: "message-v1",
              },
            ],
            obligations: [
              {
                id: "40000000-0000-4000-8000-000000000001",
                kind: "reply",
                sourceThreadRevision: "2026-08-25T14:00:00.000Z",
                state: "open",
                version: 1,
              },
            ],
          }),
        ],
        { outboundMessages: [outboundMessage] },
      ),
      MAIL_PLAYBOOK,
    );

    expect(result.obligationTransitions).toEqual([]);
  });

  it("fingerprints cross-thread correlation evidence", () => {
    const source = thread({
      messages: [
        {
          authority: "provider_projected",
          direction: "inbound",
          id: "30000000-0000-4000-8000-000000000001",
          messageId: "<source@example.com>",
          observedAt: "2026-08-25T14:00:00.000Z",
          revision: "message-v1",
        },
      ],
    });
    const first = assessMail(snapshot([source]), MAIL_PLAYBOOK);
    const second = assessMail(
      snapshot([source], {
        outboundMessages: [
          {
            accountId: source.accountId,
            observedAt: "2026-08-25T14:30:00.000Z",
            references: ["<source@example.com>"],
          },
        ],
      }),
      MAIL_PLAYBOOK,
    );

    expect(second.ledgerFingerprint).not.toBe(first.ledgerFingerprint);
  });

  it("preserves a dismissed reply obligation when newer outbound evidence exists", () => {
    const result = assessMail(
      snapshot([
        thread({
          messages: [
            {
              authority: "provider_projected",
              direction: "outbound",
              id: "30000000-0000-4000-8000-000000000001",
              observedAt: "2026-08-25T14:30:00.000Z",
              revision: "message-v2",
            },
          ],
          obligations: [
            {
              id: "40000000-0000-4000-8000-000000000001",
              kind: "reply",
              sourceThreadRevision: "2026-08-25T14:00:00.000Z",
              state: "dismissed",
              version: 1,
            },
          ],
        }),
      ]),
      MAIL_PLAYBOOK,
    );

    expect(result.obligationTransitions).toEqual([]);
    expect(result.obligationCounts.dismissed).toBe(1);
    expect(result.obligationCounts.resolved).toBe(0);
  });

  it("derives deferral from an active nohmi snooze without guessing a deadline", () => {
    const result = assessMail(
      snapshot([
        thread({
          currentDisposition: {
            disposition: "active",
            sourceThreadRevision: "2026-08-25T14:00:00.000Z",
          },
          snoozedUntil: "2026-08-26T15:00:00.000Z",
        }),
      ]),
      MAIL_PLAYBOOK,
    );

    expect(result.dispositionTransitions).toEqual([
      expect.objectContaining({ disposition: "deferred", reasonCode: "active_nohmi_snooze" }),
    ]);
    expect(result.obligationTransitions).toEqual([]);
  });

  it("blocks clean settlement when source evidence is stale", () => {
    expect(assessMail(snapshot([], { sourceFreshness: "stale" }), MAIL_PLAYBOOK)).toMatchObject({
      blockers: ["source_evidence_stale"],
      proposedSettlement: "blocked",
    });
  });

  it("fingerprints IDs and revisions but never message content", () => {
    const first = thread({ starred: true }) as MailAssessmentThreadSnapshot & { bodyText: string };
    first.bodyText = "first private body";
    const second = { ...first, bodyText: "completely different private body" };

    expect(assessMail(snapshot([first]), MAIL_PLAYBOOK).ledgerFingerprint).toBe(
      assessMail(snapshot([second]), MAIL_PLAYBOOK).ledgerFingerprint,
    );
  });

  it("keeps the fingerprint stable when a proposed question is durably reconciled", () => {
    const surfaced = thread({ starred: true });
    const before = assessMail(snapshot([surfaced]), MAIL_PLAYBOOK);
    const question = before.questions[0];
    if (!question) throw new Error("Expected a proposed question.");

    const after = assessMail(
      snapshot([
        {
          ...surfaced,
          openQuestions: [
            {
              fingerprint: question.fingerprint,
              id: "50000000-0000-4000-8000-000000000001",
              version: 1,
            },
          ],
        },
      ]),
      MAIL_PLAYBOOK,
    );

    expect(after.questions).toEqual([]);
    expect(after.openQuestionCount).toBe(1);
    expect(after.ledgerFingerprint).toBe(before.ledgerFingerprint);
  });

  it("reports rule intentions and every degraded provider-evidence state", () => {
    const matched = assessMail(
      snapshot([
        thread({
          approvedRuleMatches: [{ ruleId: "rule-1", ruleVersion: 3 }],
        }),
      ]),
      MAIL_PLAYBOOK,
    );
    expect(matched.questions).toEqual([expect.objectContaining({ kind: "needs_disposition" })]);
    expect(matched.ruleWorkIntentions).toEqual([
      expect.objectContaining({ ruleId: "rule-1", ruleVersion: 3 }),
    ]);

    const failed = assessMail(
      snapshot([], {
        effectCounts: { failed: 1, pending: 0, reconcile: 1 },
        sourceFreshness: "unavailable",
      }),
      MAIL_PLAYBOOK,
    );
    expect(failed.blockers).toEqual([
      "source_evidence_unavailable",
      "provider_effect_failed",
      "provider_effect_reconcile",
    ]);
    expect(failed.health).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ dimension: "source_trust", signal: "unknown" }),
        expect.objectContaining({ dimension: "provider_effects", signal: "strained" }),
      ]),
    );

    const pending = assessMail(
      snapshot([], { effectCounts: { failed: 0, pending: 1, reconcile: 0 } }),
      MAIL_PLAYBOOK,
    );
    expect(pending.proposedSettlement).toBe("maintained_with_questions");
    expect(pending.health).toContainEqual(
      expect.objectContaining({ dimension: "provider_effects", signal: "attention" }),
    );
  });

  it("bounds every health evidence projection without changing aggregate counts", () => {
    const crowded = Array.from({ length: 101 }, (_, index) => {
      const suffix = index.toString(16).padStart(12, "0");
      const threadId = `20000000-0000-4000-8000-${suffix}`;
      return thread({
        approvedRuleMatches: [{ ruleId: `50000000-0000-4000-8000-${suffix}`, ruleVersion: 1 }],
        id: threadId,
        obligations: [
          {
            id: `40000000-0000-4000-8000-${suffix}`,
            kind: "follow_up",
            sourceThreadRevision: "2026-08-25T14:00:00.000Z",
            state: "open",
            version: 1,
          },
        ],
        openQuestions: [
          {
            fingerprint: index.toString(16).padStart(64, "0"),
            id: `30000000-0000-4000-8000-${suffix}`,
            version: 1,
          },
        ],
        source: {
          accountId: "10000000-0000-4000-8000-000000000001",
          provider: "google",
          remoteId: `remote-${index}`,
          revision: "thread-v1",
          sourceType: "mail_thread",
        },
      });
    });

    const result = assessMail(snapshot(crowded), MAIL_PLAYBOOK);

    expect(result.openQuestionCount).toBe(101);
    expect(result.health.every(({ evidenceIds }) => evidenceIds.length <= 100)).toBe(true);
  });

  const old = "2025-03-01T09:00:00.000Z";
  const numbered = (index: number, overrides: Partial<MailAssessmentThreadSnapshot> = {}) =>
    thread({
      id: `20000000-0000-4000-8000-${index.toString().padStart(12, "0")}`,
      starred: true,
      ...overrides,
    });
  const asked = (index: number, askedByMaintenance = true) => ({
    askedByMaintenance,
    fingerprint: index.toString(16).padStart(64, "0"),
    id: `30000000-0000-4000-8000-${index.toString().padStart(12, "0")}`,
    version: 1,
  });

  it("asks about at most 25 conversations at a time, newest first", () => {
    const starred = Array.from({ length: 40 }, (_, index) =>
      numbered(index, {
        receivedAt: new Date(Date.parse("2026-08-20T00:00:00.000Z") + index * 60_000).toISOString(),
      }),
    );

    const first = assessMail(snapshot(starred), MAIL_PLAYBOOK);
    expect(first.openQuestionCount).toBe(25);
    expect(first.questions.map((question) => question.threadId)).toEqual(
      starred
        .slice(15)
        .toReversed()
        .map((item) => item.id),
    );

    // Open questions outside this scope hold places too.
    const nearlyFull = assessMail(snapshot(starred, { openQuestionTotal: 23 }), MAIL_PLAYBOOK);
    expect(nearlyFull.questions).toHaveLength(2);
    const full = assessMail(snapshot(starred, { openQuestionTotal: 75 }), MAIL_PLAYBOOK);
    expect(full.questions).toEqual([]);
  });

  it("never asks about old mail unless attention or a goal still points at it", () => {
    const rule = [{ ruleId: "rule-1", ruleVersion: 1 }];
    const result = assessMail(
      snapshot([
        numbered(1, { receivedAt: old }),
        numbered(2, { approvedRuleMatches: rule, receivedAt: old }),
        numbered(3, { attentionLinked: true, receivedAt: old }),
        numbered(4, { goalLinked: true, receivedAt: old }),
      ]),
      MAIL_PLAYBOOK,
    );
    expect(result.questions.map((question) => question.threadId).sort()).toEqual([
      numbered(3).id,
      numbered(4).id,
    ]);
  });

  it("takes back its own questions about old mail and gives their places to newer mail", () => {
    const threads = [
      ...Array.from({ length: 30 }, (_, index) =>
        numbered(index, { openQuestions: [asked(index)], receivedAt: old }),
      ),
      numbered(50, { openQuestions: [asked(50, false)], receivedAt: old }),
      numbered(51, { openQuestions: [asked(51)] }),
      numbered(52),
    ];
    const result = assessMail(snapshot(threads, { openQuestionTotal: 32 }), MAIL_PLAYBOOK);

    expect(result.questionWithdrawals).toHaveLength(30);
    expect(result.questionWithdrawals[0]).toEqual({
      expectedVersion: 1,
      questionId: asked(0).id,
      threadId: numbered(0).id,
    });
    expect(result.questions.map((question) => question.threadId)).toEqual([numbered(52).id]);
    expect(result.openQuestionCount).toBe(3);

    // Newer mail may not have arrived yet, so nothing closes on stale evidence.
    const stale = assessMail(snapshot(threads, { sourceFreshness: "stale" }), MAIL_PLAYBOOK);
    expect(stale.questionWithdrawals).toEqual([]);
  });
});
