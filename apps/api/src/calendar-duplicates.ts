import type { calendarEvents } from "@personal-os/database";
import { isNotionCalendarCopy } from "@personal-os/domain";

/*
 * One real event can reach nohmi several times: the same invitation in two accounts, a "Busy" copy
 * another app wrote to a work calendar, or one flight added by two apps. This module decides which
 * records are the same event and which record speaks for them. It never changes a calendar.
 */

type CalendarEventRecord = typeof calendarEvents.$inferSelect;
type EventIdentity = {
  /** The record shown for each input record; a record shown as itself maps to its own id. */
  canonicalIdBySourceId: Map<string, string>;
  records: CalendarEventRecord[];
};

function iCalendarUidValue(line: string): string | null {
  if (!/^UID(?:;|:)/i.test(line)) return null;

  let escaped = false;
  let quoted = false;
  for (let index = 3; index < line.length; index += 1) {
    const character = line[index];
    if (escaped) {
      escaped = false;
    } else if (character === "\\") {
      escaped = true;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === ":" && !quoted) {
      const value = line.slice(index + 1).trim();
      return value || null;
    }
  }
  return null;
}

function providerIndependentEventUid(record: CalendarEventRecord): string | null {
  const googleUid = record.raw?.iCalUID;
  if (typeof googleUid === "string" && googleUid.trim()) return googleUid.trim();

  const calendarData = record.raw?.data;
  if (typeof calendarData !== "string") return null;
  const unfoldedLines = calendarData.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  for (const line of unfoldedLines) {
    const uid = iCalendarUidValue(line);
    if (uid) return uid;
  }
  return null;
}

function normalizedEventTitle(title: string): string {
  return title.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

type EventIdentityCluster = {
  accountIds: Set<string>;
  calendarIds: Set<string>;
  canonicalId: string;
  hasLocalSource: boolean;
  memberIds: Set<string>;
};

/** Collapses exact provider mirrors without collapsing separate events within one calendar. */
function collapseMirrors(
  records: CalendarEventRecord[],
  accountIdByCalendarId: ReadonlyMap<string, string>,
): Map<string, string> {
  const canonicalIdBySourceId = new Map<string, string>();
  const clustersByKey = new Map<string, EventIdentityCluster[]>();

  for (const record of records) {
    const occurrence = [record.startsAt.toISOString(), record.endsAt.toISOString(), record.allDay];
    const semanticKey = `semantic:${JSON.stringify([
      normalizedEventTitle(record.title),
      ...occurrence,
    ])}`;
    const uid = record.blockSourceEventId ? null : providerIndependentEventUid(record);
    const uidKey = uid ? `uid:${JSON.stringify([uid, ...occurrence])}` : null;
    const accountId = accountIdByCalendarId.get(record.calendarId);
    const uidCluster = uidKey
      ? clustersByKey
          .get(uidKey)
          ?.find((candidate) => !candidate.calendarIds.has(record.calendarId))
      : undefined;
    const semanticCluster =
      !record.blockSourceEventId && record.provider !== "local" && accountId
        ? clustersByKey
            .get(semanticKey)
            ?.find(
              (candidate) =>
                !candidate.hasLocalSource &&
                !candidate.calendarIds.has(record.calendarId) &&
                !candidate.accountIds.has(accountId),
            )
        : undefined;
    let cluster = uidCluster ?? semanticCluster;
    const keys = record.blockSourceEventId ? [] : uidKey ? [uidKey, semanticKey] : [semanticKey];

    if (
      uidCluster &&
      semanticCluster &&
      uidCluster !== semanticCluster &&
      ![...uidCluster.calendarIds].some((calendarId) => semanticCluster.calendarIds.has(calendarId))
    ) {
      for (const memberId of semanticCluster.memberIds) {
        uidCluster.memberIds.add(memberId);
        canonicalIdBySourceId.set(memberId, uidCluster.canonicalId);
      }
      for (const account of semanticCluster.accountIds) uidCluster.accountIds.add(account);
      for (const calendar of semanticCluster.calendarIds) uidCluster.calendarIds.add(calendar);
      uidCluster.hasLocalSource ||= semanticCluster.hasLocalSource;
      for (const [key, clusters] of clustersByKey) {
        if (!clusters.includes(semanticCluster)) continue;
        clustersByKey.set(key, [
          ...new Set(
            clusters.map((candidate) => (candidate === semanticCluster ? uidCluster : candidate)),
          ),
        ]);
      }
      cluster = uidCluster;
    }

    if (cluster) {
      if (accountId) cluster.accountIds.add(accountId);
      cluster.calendarIds.add(record.calendarId);
      cluster.hasLocalSource ||= record.provider === "local";
      cluster.memberIds.add(record.id);
      canonicalIdBySourceId.set(record.id, cluster.canonicalId);
      for (const key of keys) {
        const clusters = clustersByKey.get(key) ?? [];
        if (!clusters.includes(cluster)) clustersByKey.set(key, [...clusters, cluster]);
      }
      continue;
    }

    const nextCluster = {
      accountIds: new Set(accountId ? [accountId] : []),
      calendarIds: new Set([record.calendarId]),
      canonicalId: record.id,
      hasLocalSource: record.provider === "local",
      memberIds: new Set([record.id]),
    };
    canonicalIdBySourceId.set(record.id, record.id);
    for (const key of keys) {
      clustersByKey.set(key, [...(clustersByKey.get(key) ?? []), nextCluster]);
    }
  }
  return canonicalIdBySourceId;
}

const genericCopyTitles = new Set(["", "busy", "blocked", "untitled event"]);
const flightContextPattern = /✈|\b[Ff]light\b|\b[A-Z]{3}\s*(?:→|➔|➜|->|–|-|to)\s*[A-Z]{3}\b/u;
const flightNumberPattern = /\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?(\d{1,4})\b/gu;
/** Two apps may disagree on a flight's time by a delay; the same number never flies twice in it. */
const flightWindow = 3 * 3_600_000;
const invitationServices = [
  { name: "luma", pattern: /\b(?:lu\.ma|luma\.com|luma-mail\.com)\b/i },
  { name: "partiful", pattern: /\bpartiful\.com\b/i },
] as const;

function isNotionCopy(record: CalendarEventRecord) {
  return !record.blockSourceEventId && isNotionCalendarCopy(record.notes);
}

function times(record: CalendarEventRecord) {
  return JSON.stringify([
    record.startsAt.toISOString(),
    record.endsAt.toISOString(),
    record.allDay,
  ]);
}

/** The flight a title names, such as "AA1234". The title must also read like a flight. */
function flightNumbers(record: CalendarEventRecord): string[] {
  if (record.allDay || !flightContextPattern.test(record.title)) return [];
  return [...record.title.matchAll(flightNumberPattern)].map(
    ([, airline, number]) => `${airline}${Number(number)}`,
  );
}

function invitationService(record: CalendarEventRecord) {
  const organizer = record.raw?.organizer;
  const organizerEmail =
    organizer && typeof organizer === "object"
      ? (organizer as Record<string, unknown>).email
      : undefined;
  const text = [record.notes, record.url, record.location, organizerEmail].join("\n");
  return invitationServices.find(({ pattern }) => pattern.test(text))?.name ?? null;
}

/** The title without the service's own suffix, such as "Rooftop party | Partiful". */
function invitationTitle(title: string) {
  return normalizedEventTitle(title).replace(/\s*[|·]\s*(?:luma|partiful)$/, "");
}

/**
 * Keys that two records of one event share even when their stored identities differ. Each is
 * narrow on purpose: showing an event twice is a nuisance, hiding a different one loses it.
 */
function looseKeys(record: CalendarEventRecord): string[] {
  const start = [record.startsAt.toISOString(), record.allDay];
  const keys: string[] = [];
  // Google stores a subscribed calendar's copy under the original ID with a leading "_".
  const remoteId = record.provider === "google" ? record.remoteEventId?.replace(/^_/, "") : null;
  if (remoteId && remoteId.length >= 8) keys.push(`remote:${JSON.stringify([remoteId, ...start])}`);
  const service = invitationService(record);
  if (service)
    keys.push(`invite:${JSON.stringify([service, invitationTitle(record.title), ...start])}`);
  return keys;
}

/**
 * Collapses the records of one real event into the record that should be shown. `records` come in
 * priority order. After exact mirrors, it recognizes the copies other apps make:
 *
 * - one invitation (Luma, Partiful) in two calendars of one account;
 * - one flight added by two apps whose times differ by minutes;
 * - a copy Notion Calendar blocked on another calendar, which always gives way to its original.
 *
 * nohmi's own linked blocks are never matched here; they already name their source.
 */
export function deduplicateEvents(
  records: CalendarEventRecord[],
  accountIdByCalendarId: ReadonlyMap<string, string>,
): EventIdentity {
  // An original speaks for its copy even when the copy's calendar comes first.
  const canonicalIdBySourceId = collapseMirrors(
    [
      ...records.filter((record) => !isNotionCopy(record)),
      ...records.filter((record) => isNotionCopy(record)),
    ],
    accountIdByCalendarId,
  );
  const calendarIdsByCanonicalId = new Map<string, Set<string>>();
  for (const record of records) {
    const canonicalId = canonicalIdBySourceId.get(record.id) as string;
    const calendarIds = calendarIdsByCanonicalId.get(canonicalId) ?? new Set();
    calendarIdsByCanonicalId.set(canonicalId, calendarIds.add(record.calendarId));
  }
  const fold = (fromId: string, intoId: string) => {
    for (const [sourceId, canonicalId] of canonicalIdBySourceId)
      if (canonicalId === fromId) canonicalIdBySourceId.set(sourceId, intoId);
    const calendarIds = calendarIdsByCanonicalId.get(intoId);
    for (const id of calendarIdsByCanonicalId.get(fromId) ?? []) calendarIds?.add(id);
    calendarIdsByCanonicalId.delete(fromId);
  };
  const canonical = (record: CalendarEventRecord) => canonicalIdBySourceId.get(record.id) as string;
  // Two events in one calendar are two events, whatever else they share.
  const disjoint = (left: string, right: string) =>
    ![...(calendarIdsByCanonicalId.get(left) ?? [])].some((id) =>
      calendarIdsByCanonicalId.get(right)?.has(id),
    );

  const originals = records.filter((record) => !record.blockSourceEventId && !isNotionCopy(record));
  const byKey = new Map<string, CalendarEventRecord[]>();
  const byFlight = new Map<string, CalendarEventRecord[]>();
  const byTimes = new Map<string, CalendarEventRecord[]>();
  for (const record of originals) {
    for (const key of looseKeys(record)) {
      const matches = byKey.get(key) ?? [];
      const match = matches.find((candidate) => disjoint(canonical(candidate), canonical(record)));
      if (match) fold(canonical(record), canonical(match));
      byKey.set(key, [...matches, record]);
    }
    for (const flight of flightNumbers(record)) {
      const matches = byFlight.get(flight) ?? [];
      const match = matches.find(
        (candidate) =>
          canonical(candidate) !== canonical(record) &&
          Math.abs(candidate.startsAt.getTime() - record.startsAt.getTime()) <= flightWindow,
      );
      if (match) fold(canonical(record), canonical(match));
      byFlight.set(flight, [...matches, record]);
    }
    const key = times(record);
    byTimes.set(key, [...(byTimes.get(key) ?? []), record]);
  }
  for (const copy of records) {
    if (!isNotionCopy(copy)) continue;
    const title = normalizedEventTitle(copy.title);
    // An original that holds no time cannot speak for a copy that does.
    const candidates = (byTimes.get(times(copy)) ?? []).filter(
      (original) =>
        original.calendarId !== copy.calendarId &&
        original.status !== "cancelled" &&
        original.transparency !== "free",
    );
    const original =
      candidates.find((candidate) => normalizedEventTitle(candidate.title) === title) ??
      (genericCopyTitles.has(title) ? candidates[0] : undefined);
    if (original && canonical(original) !== canonical(copy))
      fold(canonical(copy), canonical(original));
  }
  return {
    canonicalIdBySourceId,
    records: records.filter((record) => canonicalIdBySourceId.get(record.id) === record.id),
  };
}

/**
 * The same, for records that are about to be listed once for each time they happen. A stored series
 * says only when it began, so it never meets an event that happens once here: folding either into
 * the other would take the series' later dates with it. Their occurrences are compared afterwards.
 */
export function deduplicateBeforeExpansion(
  records: CalendarEventRecord[],
  accountIdByCalendarId: ReadonlyMap<string, string>,
): EventIdentity {
  // Google is stored as one record for each occurrence.
  const isSeries = (record: CalendarEventRecord) =>
    record.recurrence.length > 0 && record.provider !== "google";
  const canonicalIdBySourceId = new Map(
    [records.filter(isSeries), records.filter((record) => !isSeries(record))].flatMap((alike) => [
      ...deduplicateEvents(alike, accountIdByCalendarId).canonicalIdBySourceId,
    ]),
  );
  return {
    canonicalIdBySourceId,
    records: records.filter((record) => canonicalIdBySourceId.get(record.id) === record.id),
  };
}

/** Every shown record that speaks for others, with the records folded into it. */
export function foldedCopies(records: CalendarEventRecord[], identity: EventIdentity) {
  return identity.records.flatMap((shown) => {
    const copies = records.filter(
      (record) =>
        record.id !== shown.id && identity.canonicalIdBySourceId.get(record.id) === shown.id,
    );
    return copies.length ? [{ eventId: shown.id, records: copies }] : [];
  });
}
