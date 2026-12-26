import type {
  CalendarFinding,
  CalendarFindingEvidence,
  CalendarFindingKind,
  CalendarHealthAssessment,
  CalendarMaintenanceScope,
  CalendarRecommendation,
  CalendarReviewState,
  CalendarSourceFreshness,
  MaterialSourceReference,
} from "@personal-os/domain";
import { CALENDAR_PLAYBOOK } from "./calendar-playbook.js";
import { sha256 } from "./digest.js";

type AssessmentEvent = {
  allDay: boolean;
  blockSourceEventId: string | null;
  calendarId: string;
  endsAt: string;
  id: string;
  provider: "google" | "icloud" | "local";
  recurrence: string[];
  remoteEventId: string | null;
  revision: string;
  startsAt: string;
  status: "confirmed" | "tentative" | "cancelled";
  transparency: "busy" | "free";
  updatedAt: string;
};

type AssessmentSource = {
  accountId: string;
  calendarId: string;
  calendarRevision: string;
  isWritable: boolean;
  lastSyncedAt: string | null;
  provider: "google" | "icloud" | "local";
  recurrencePresent: boolean;
  remoteCalendarId: string | null;
  syncGeneration: number;
  syncRecovery: "automatic" | "operator" | "reconnect" | null;
  syncStatus: "idle" | "syncing" | "error";
};

export type CalendarAssessmentSnapshot = {
  activeProfile: {
    afterBufferMinutes: number;
    beforeBufferMinutes: number;
    id: string;
    version: number;
  } | null;
  evidenceCutoff: Date;
  evidenceLimits: { eventBudgetExceeded: boolean; openFindingBudgetExceeded: boolean };
  events: AssessmentEvent[];
  existingOpenFindings: Array<{ fingerprint: string; id: string; kind: string }>;
  existingOpenFindingSnapshots: CalendarFinding[];
  openFindingLedger: { count: number; fingerprint: string; unsupportedCount: number };
  scope: CalendarMaintenanceScope;
  scopeEnd: Date;
  scopeStart: Date;
  sources: AssessmentSource[];
};

export type CalendarAssessmentDraft = {
  evidenceLimited: boolean;
  findingResolutionSafe: boolean;
  findings: Array<
    Omit<CalendarFinding, "firstObservedAt" | "id" | "lastObservedAt" | "resolvedAt" | "status">
  >;
  health: Array<
    Omit<CalendarHealthAssessment, "evidenceFindingIds"> & { evidenceFindingFingerprints: string[] }
  >;
  recommendations: Array<
    Omit<CalendarRecommendation, "findingIds"> & { findingFingerprints: string[] }
  >;
  projectedOpenFindingCount: number | null;
  rulebookVersion: string;
  sourceFreshness: CalendarSourceFreshness[];
  state: CalendarReviewState;
  unsupportedOpenFindingCount: number;
};

export const CALENDAR_ASSESSMENT_BUDGETS = Object.freeze({ events: 250, findings: 100 });

type DraftFinding = CalendarAssessmentDraft["findings"][number];
type EventPair = readonly [AssessmentEvent, AssessmentEvent];

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const RELEASE_UNKNOWN_DIMENSIONS = [
  "protected_time",
  "meeting_load",
  "out_of_hours",
  "breaks_and_recovery",
  "schedule_volatility",
] as const;
const SUPPORTED_FINDING_KINDS = new Set<string>(CALENDAR_PLAYBOOK.supportedFindingKinds);

function compareById<T extends { id: string }>(left: T, right: T): number {
  return left.id.localeCompare(right.id);
}

function compareSources(left: AssessmentSource, right: AssessmentSource): number {
  return (
    left.accountId.localeCompare(right.accountId) ||
    left.calendarId.localeCompare(right.calendarId) ||
    left.provider.localeCompare(right.provider)
  );
}

function canonicalJson(value: unknown): string {
  const canonicalize = (candidate: unknown): unknown => {
    if (Array.isArray(candidate)) return candidate.map(canonicalize);
    if (candidate && typeof candidate === "object") {
      return Object.fromEntries(
        Object.entries(candidate)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, nested]) => [key, canonicalize(nested)]),
      );
    }
    return candidate;
  };
  return JSON.stringify(canonicalize(value));
}

function projectedOpenFindingIdentities(
  snapshot: CalendarAssessmentSnapshot,
  assessedFindings: ReadonlyArray<Pick<DraftFinding, "fingerprint" | "kind">>,
  retainExistingSupported: boolean,
): Array<{ fingerprint: string; id: string; kind: string }> {
  const projected = new Map<string, { fingerprint: string; id: string; kind: string }>();
  for (const finding of snapshot.existingOpenFindings) {
    if (retainExistingSupported || !SUPPORTED_FINDING_KINDS.has(finding.kind)) {
      projected.set(finding.fingerprint, finding);
    }
  }
  for (const finding of assessedFindings) {
    projected.set(finding.fingerprint, {
      fingerprint: finding.fingerprint,
      id: "assessed",
      kind: finding.kind,
    });
  }
  return [...projected.values()].sort((left, right) =>
    left.fingerprint.localeCompare(right.fingerprint),
  );
}

function rulebookVersion(activeProfile: CalendarAssessmentSnapshot["activeProfile"]): string {
  return activeProfile
    ? `calendar-profile/${activeProfile.id}/v${activeProfile.version}`
    : "calendar-profile/none";
}

function sourceReference(source: AssessmentSource): MaterialSourceReference {
  return {
    accountId: source.accountId,
    provider: source.provider,
    remoteId: source.provider === "local" ? source.calendarId : source.remoteCalendarId,
    revision: source.calendarRevision,
    sourceType: "calendar_event",
  };
}

function eventReference(
  event: AssessmentEvent,
  source: AssessmentSource | undefined,
): MaterialSourceReference {
  return {
    accountId: source?.accountId ?? null,
    provider: event.provider,
    remoteId: event.provider === "local" ? event.id : event.remoteEventId,
    revision: event.revision,
    sourceType: "calendar_event",
  };
}

function eventIsInScope(event: AssessmentEvent, snapshot: CalendarAssessmentSnapshot): boolean {
  if (event.recurrence.length > 0) return true;
  const startsAt = new Date(event.startsAt).getTime();
  const endsAt = new Date(event.endsAt).getTime();
  return startsAt < snapshot.scopeEnd.getTime() && endsAt > snapshot.scopeStart.getTime();
}

function sourceState(
  source: AssessmentSource,
  evidenceCutoff: Date,
): CalendarSourceFreshness["state"] {
  if (source.provider === "local") return "current";
  if (source.syncRecovery === "operator" || source.syncRecovery === "reconnect") {
    return "unavailable";
  }
  if (
    source.syncStatus === "idle" &&
    source.syncRecovery === null &&
    source.lastSyncedAt !== null &&
    evidenceCutoff.getTime() - new Date(source.lastSyncedAt).getTime() >= 0 &&
    evidenceCutoff.getTime() - new Date(source.lastSyncedAt).getTime() <=
      CALENDAR_PLAYBOOK.sourceFreshnessMinutes * MINUTE_MS
  ) {
    return "current";
  }
  return "stale";
}

function sourceReason(state: CalendarSourceFreshness["state"]): string | null {
  if (state === "current") return null;
  if (state === "unavailable") {
    return "Connected calendar evidence requires operator action or reconnection.";
  }
  return "Connected calendar evidence is not current at the assessment cutoff.";
}

function sourceFinding(
  kind: "source_stale" | "source_unavailable" | "recurrence_unassessed",
  source: AssessmentSource,
  rulebook: string,
): DraftFinding {
  const evidence: CalendarFindingEvidence = {
    accountId: source.accountId,
    calendarId: source.calendarId,
    type: "source",
  };
  const sourceReferences = [sourceReference(source)];
  const summary =
    kind === "source_unavailable"
      ? "This calendar source is unavailable for a settled assessment."
      : kind === "source_stale"
        ? "This calendar source is not current enough for a settled assessment."
        : "Recurring events are not expanded in this release, so this calendar source is incomplete.";
  return makeFinding({
    evidence,
    kind,
    rulebook,
    severity: kind === "source_unavailable" ? "strained" : "attention",
    sourceReferences,
    summary,
  });
}

function sortedPair(left: AssessmentEvent, right: AssessmentEvent): EventPair {
  return compareById(left, right) <= 0 ? [left, right] : [right, left];
}

function pairEvidence(
  first: AssessmentEvent,
  second: AssessmentEvent,
  startsAt: string,
  endsAt: string,
): CalendarFindingEvidence {
  const [left, right] = sortedPair(first, second);
  return {
    endsAt,
    eventIds: [left.id, right.id],
    minutes: Math.max(
      0,
      Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / MINUTE_MS),
    ),
    revisions: [left.revision, right.revision],
    startsAt,
    type: "event_pair",
  };
}

function pairSourceReferences(
  first: AssessmentEvent,
  second: AssessmentEvent,
  sourcesByCalendarId: Map<string, AssessmentSource>,
): MaterialSourceReference[] {
  return sortedPair(first, second).map((event) =>
    eventReference(event, sourcesByCalendarId.get(event.calendarId)),
  );
}

function makeFinding(input: {
  evidence: CalendarFindingEvidence;
  kind: CalendarFindingKind;
  rulebook: string;
  severity: DraftFinding["severity"];
  sourceReferences: MaterialSourceReference[];
  summary: string;
}): DraftFinding {
  return {
    evidence: input.evidence,
    evidenceCutoff: "",
    fingerprint: sha256(
      canonicalJson({
        evidence: input.evidence,
        kind: input.kind,
        playbookVersion: CALENDAR_PLAYBOOK.version,
        rulebookVersion: input.rulebook,
        sourceReferences: input.sourceReferences,
      }),
    ),
    kind: input.kind,
    playbookVersion: CALENDAR_PLAYBOOK.version,
    rulebookVersion: input.rulebook,
    severity: input.severity,
    sourceReferences: input.sourceReferences,
    summary: input.summary,
  };
}

function recommendationFor(finding: DraftFinding, snapshot: CalendarAssessmentSnapshot) {
  const copy: Record<CalendarFindingKind, string> = {
    buffer_shortfall: "Review the transition buffer around the affected schedule window.",
    event_overlap: "Review the conflicting schedule window before relying on it.",
    recurrence_unassessed:
      "Expand or otherwise assess the recurring schedule before relying on this review.",
    source_stale: "Refresh the calendar source before relying on this review.",
    source_unavailable: "Restore access to the calendar source before relying on this review.",
    tentative_hold: "Review whether the tentative schedule hold is still needed.",
  };
  return {
    assumptions: ["This release provides advisory findings and does not change calendar events."],
    confidence:
      finding.kind === "source_stale" ||
      finding.kind === "source_unavailable" ||
      finding.kind === "recurrence_unassessed"
        ? "low"
        : "medium",
    findingFingerprints: [finding.fingerprint],
    horizon: {
      end: snapshot.scopeEnd.toISOString(),
      start: snapshot.scopeStart.toISOString(),
    },
    key: `calendar-${finding.kind}`,
    summary: copy[finding.kind],
    tradeoffs: ["The assessment cannot infer intent or make a calendar change."],
  } satisfies CalendarAssessmentDraft["recommendations"][number];
}

/**
 * Stable identity for whether a persisted assessment still represents the same
 * source, event, profile, and policy inputs. It intentionally excludes the
 * wall-clock evidence cutoff and all private provider content.
 */
export function calendarLedgerFingerprint(
  snapshot: CalendarAssessmentSnapshot,
  assessment = assessCalendar(snapshot),
): string {
  const rulebook = rulebookVersion(snapshot.activeProfile);
  const projectedOpenFindings = projectedOpenFindingIdentities(
    snapshot,
    assessment.findings,
    assessment.evidenceLimited,
  );
  return sha256(
    canonicalJson({
      activeProfile: snapshot.activeProfile
        ? {
            afterBufferMinutes: snapshot.activeProfile.afterBufferMinutes,
            beforeBufferMinutes: snapshot.activeProfile.beforeBufferMinutes,
            id: snapshot.activeProfile.id,
            version: snapshot.activeProfile.version,
          }
        : null,
      events: [...snapshot.events]
        .sort(compareById)
        .map(
          ({
            allDay,
            blockSourceEventId,
            calendarId,
            endsAt,
            id,
            provider,
            recurrence,
            remoteEventId,
            revision,
            startsAt,
            status,
            transparency,
            updatedAt,
          }) => ({
            allDay,
            blockSourceEventId,
            calendarId,
            endsAt,
            id,
            provider,
            recurrence,
            remoteEventId,
            revision,
            startsAt,
            status,
            transparency,
            updatedAt,
          }),
        ),
      evidenceLimits: snapshot.evidenceLimits,
      openFindingLedger: snapshot.evidenceLimits.openFindingBudgetExceeded
        ? snapshot.openFindingLedger
        : projectedOpenFindings,
      playbookVersion: CALENDAR_PLAYBOOK.version,
      rulebookVersion: rulebook,
      scope: snapshot.scope,
      sources: [...snapshot.sources]
        .sort(compareSources)
        .map(
          ({
            accountId,
            calendarId,
            calendarRevision,
            isWritable,
            lastSyncedAt,
            provider,
            recurrencePresent,
            remoteCalendarId,
            syncGeneration,
            syncRecovery,
            syncStatus,
          }) => ({
            accountId,
            calendarId,
            calendarRevision,
            isWritable,
            lastSyncedAt,
            provider,
            recurrencePresent,
            remoteCalendarId,
            syncGeneration,
            syncRecovery,
            syncStatus,
          }),
        ),
    }),
  );
}

/** Evaluate one immutable Calendar evidence snapshot without database or provider access. */
export function assessCalendar(snapshot: CalendarAssessmentSnapshot): CalendarAssessmentDraft {
  const rulebook = rulebookVersion(snapshot.activeProfile);
  const sources = [...snapshot.sources].sort(compareSources);
  const events = snapshot.events
    .filter((event) => eventIsInScope(event, snapshot))
    .sort(compareById);
  const sourcesByCalendarId = new Map(sources.map((source) => [source.calendarId, source]));
  const recurrenceByCalendarId = new Set(
    events.filter((event) => event.recurrence.length > 0).map((event) => event.calendarId),
  );
  const sourceEvidenceUnsettled = sources.some(
    (source) =>
      sourceState(source, snapshot.evidenceCutoff) !== "current" ||
      recurrenceByCalendarId.has(source.calendarId),
  );
  const findings: DraftFinding[] = [];
  let findingBudgetExceeded = false;
  const pushFinding = (finding: DraftFinding): void => {
    if (findings.length < CALENDAR_ASSESSMENT_BUDGETS.findings) findings.push(finding);
    else findingBudgetExceeded = true;
  };
  const inputEvidenceLimited =
    snapshot.evidenceLimits.eventBudgetExceeded ||
    snapshot.evidenceLimits.openFindingBudgetExceeded;
  let sourceFreshness = sources.map((source) => {
    const state = sourceState(source, snapshot.evidenceCutoff);
    const completeness = recurrenceByCalendarId.has(source.calendarId) ? "partial" : "complete";
    if (state !== "current") {
      pushFinding(
        sourceFinding(
          state === "unavailable" ? "source_unavailable" : "source_stale",
          source,
          rulebook,
        ),
      );
    }
    if (completeness === "partial") {
      pushFinding(sourceFinding("recurrence_unassessed", source, rulebook));
    }
    return {
      accountId: source.accountId,
      calendarId: source.calendarId,
      completeness: inputEvidenceLimited ? "partial" : completeness,
      evidenceCutoff: snapshot.evidenceCutoff.toISOString(),
      lastSyncedAt: source.lastSyncedAt,
      provider: source.provider,
      readable: state !== "unavailable",
      reason: inputEvidenceLimited
        ? state === "current"
          ? "This source is current; the assessment stopped at its evidence budget."
          : sourceReason(state)
        : completeness === "partial" && state === "current"
          ? "Recurring events are not expanded in this release."
          : sourceReason(state),
      recovery: source.syncRecovery,
      state,
      writable: source.isWritable,
    } satisfies CalendarSourceFreshness;
  });

  const candidates = events
    .filter(
      (event) =>
        event.status !== "cancelled" &&
        event.transparency === "busy" &&
        !event.allDay &&
        event.blockSourceEventId === null &&
        event.recurrence.length === 0,
    )
    .sort(
      (left, right) =>
        new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime() ||
        compareById(left, right),
    );

  for (let firstIndex = 0; firstIndex < candidates.length; firstIndex += 1) {
    const first = candidates[firstIndex] as AssessmentEvent;
    for (let secondIndex = firstIndex + 1; secondIndex < candidates.length; secondIndex += 1) {
      const second = candidates[secondIndex] as AssessmentEvent;
      const overlapStart = Math.max(
        new Date(first.startsAt).getTime(),
        new Date(second.startsAt).getTime(),
      );
      const overlapEnd = Math.min(
        new Date(first.endsAt).getTime(),
        new Date(second.endsAt).getTime(),
      );
      if (overlapEnd <= overlapStart) continue;
      pushFinding(
        makeFinding({
          evidence: pairEvidence(
            first,
            second,
            new Date(overlapStart).toISOString(),
            new Date(overlapEnd).toISOString(),
          ),
          kind: "event_overlap",
          rulebook,
          severity: "strained",
          sourceReferences: pairSourceReferences(first, second, sourcesByCalendarId),
          summary: "Two timed busy events overlap in the assessed schedule window.",
        }),
      );
    }
  }

  for (const event of events) {
    if (
      event.status !== "cancelled" &&
      event.status === "tentative" &&
      new Date(event.startsAt).getTime() > snapshot.evidenceCutoff.getTime() &&
      snapshot.evidenceCutoff.getTime() - new Date(event.updatedAt).getTime() >=
        CALENDAR_PLAYBOOK.tentativeHoldAgeDays * DAY_MS
    ) {
      pushFinding(
        makeFinding({
          evidence: {
            endsAt: event.endsAt,
            eventId: event.id,
            revision: event.revision,
            startsAt: event.startsAt,
            type: "event",
          },
          kind: "tentative_hold",
          rulebook,
          severity: "attention",
          sourceReferences: [eventReference(event, sourcesByCalendarId.get(event.calendarId))],
          summary: "A future tentative schedule hold has not been updated recently.",
        }),
      );
    }
  }

  if (snapshot.activeProfile) {
    const requiredBufferMinutes = Math.max(
      snapshot.activeProfile.afterBufferMinutes,
      snapshot.activeProfile.beforeBufferMinutes,
    );
    let frontier = candidates[0] as AssessmentEvent;
    for (let index = 1; index < candidates.length; index += 1) {
      const second = candidates[index] as AssessmentEvent;
      const gapStart = new Date(frontier.endsAt).getTime();
      const gapEnd = new Date(second.startsAt).getTime();
      if (gapEnd > gapStart && gapEnd - gapStart < requiredBufferMinutes * MINUTE_MS) {
        pushFinding(
          makeFinding({
            evidence: pairEvidence(frontier, second, frontier.endsAt, second.startsAt),
            kind: "buffer_shortfall",
            rulebook,
            severity: "attention",
            sourceReferences: pairSourceReferences(frontier, second, sourcesByCalendarId),
            summary: "Adjacent timed busy events do not meet the active transition buffer.",
          }),
        );
      }
      if (new Date(second.endsAt).getTime() > gapStart) frontier = second;
    }
  }

  if (findingBudgetExceeded) {
    sourceFreshness = sourceFreshness.map((source) => ({
      ...source,
      completeness: "partial" as const,
      reason:
        source.state === "current"
          ? "This source is current; the assessment stopped at its findings budget."
          : source.reason,
    }));
  }
  const missingSource = sourceFreshness.length === 0;
  const completeEvidence =
    !missingSource &&
    sourceFreshness.every(
      (source) => source.state === "current" && source.completeness === "complete",
    );
  const unavailable = sourceFreshness.some((source) => source.state === "unavailable");
  const missingProfile = snapshot.activeProfile === null;
  const unsupportedOpenFindings = snapshot.openFindingLedger.unsupportedCount > 0;
  const unsettledSourceEvidence = sourceFreshness.some(
    (source) => source.state !== "current" || source.completeness !== "complete",
  );
  const sourceDegraded = missingSource || unsettledSourceEvidence;
  // Partial coverage still needs attention (the domain contract forbids a healthy signal), but
  // the summary must not call a current source stale when only the assessment was truncated.
  const sourceStale = sourceFreshness.some((source) => source.state !== "current");
  const settlementBlocked = sourceDegraded || missingProfile || unsupportedOpenFindings;
  const sourceEvidenceFingerprints = findings
    .filter(
      (finding) =>
        finding.kind === "source_stale" ||
        finding.kind === "source_unavailable" ||
        finding.kind === "recurrence_unassessed",
    )
    .map((finding) => finding.fingerprint);
  const overlaps = findings.filter((finding) => finding.kind === "event_overlap");
  const bufferShortfalls = findings.filter((finding) => finding.kind === "buffer_shortfall");
  const health: CalendarAssessmentDraft["health"] = [
    {
      dimension: "source_trust",
      evidenceFindingFingerprints: sourceEvidenceFingerprints,
      signal: missingSource
        ? "unknown"
        : unavailable
          ? "strained"
          : sourceDegraded
            ? "attention"
            : "healthy",
      summary: missingSource
        ? "No selected Calendar source is available to assess."
        : unavailable
          ? "Required calendar evidence is unavailable."
          : sourceStale
            ? "Some selected calendar sources are not current."
            : completeEvidence
              ? "All selected calendar sources are current and complete."
              : "All selected calendar sources are current; this assessment covered part of their schedule.",
    },
    {
      dimension: "hard_conflicts",
      evidenceFindingFingerprints: overlaps.map((finding) => finding.fingerprint),
      signal: overlaps.length > 0 ? "strained" : completeEvidence ? "healthy" : "unknown",
      summary:
        overlaps.length > 0
          ? "Direct timed busy-event conflicts were found."
          : completeEvidence
            ? "No direct timed busy-event conflicts were found."
            : "Conflict coverage is incomplete because required evidence is not settled.",
    },
    {
      dimension: "buffer_and_travel",
      evidenceFindingFingerprints: bufferShortfalls.map((finding) => finding.fingerprint),
      signal: bufferShortfalls.length > 0 ? "attention" : "unknown",
      summary:
        bufferShortfalls.length > 0
          ? "Some adjacent timed busy events fall short of the active transition buffer."
          : "Travel feasibility is not calculated in this release.",
    },
    ...RELEASE_UNKNOWN_DIMENSIONS.map((dimension) => ({
      dimension,
      evidenceFindingFingerprints: [],
      signal: "unknown" as const,
      summary: "This health dimension is not calculated in release 1.0.0.",
    })),
  ];

  const findingsWithCutoff = findings.map((finding) => ({
    ...finding,
    evidenceCutoff: snapshot.evidenceCutoff.toISOString(),
  }));
  const findingResolutionSafe =
    !snapshot.evidenceLimits.eventBudgetExceeded &&
    !findingBudgetExceeded &&
    !missingSource &&
    !missingProfile &&
    !sourceEvidenceUnsettled;
  const evidenceLimited =
    !findingResolutionSafe || snapshot.evidenceLimits.openFindingBudgetExceeded;
  return {
    evidenceLimited,
    findingResolutionSafe,
    findings: findingsWithCutoff,
    health,
    projectedOpenFindingCount:
      evidenceLimited || unsupportedOpenFindings
        ? null
        : projectedOpenFindingIdentities(snapshot, findings, evidenceLimited).length,
    recommendations: findings.map((finding) => recommendationFor(finding, snapshot)),
    rulebookVersion: rulebook,
    sourceFreshness,
    state: settlementBlocked
      ? "blocked"
      : findings.length > 0
        ? "maintained_with_questions"
        : "maintained",
    unsupportedOpenFindingCount: snapshot.openFindingLedger.unsupportedCount,
  };
}
