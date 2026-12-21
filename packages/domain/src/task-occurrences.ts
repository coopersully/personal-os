import { idSchema, isoDateTimeSchema } from "./common.js";

type Kind = "task" | "reminder";
type Identity = { owner: string; serverUrl: string };
type Ref = Identity &
  (
    | { kind: "task"; id: string; revision: number }
    | { kind: "reminder"; id: string; revision: string }
  );
type Binding = { userId: string; taskId: string; taskRevision: number; occurrenceId: string };

/** Supplied by the owner-scoped source reader. A Reminder revision is updatedAt.
 * "local" requires positive knowledge that this Task has no import binding. */
export type AuthorizedOccurrence = Ref &
  (
    | { kind: "task"; binding: "local" | Binding | null }
    | {
        kind: "reminder";
        verifiedTarget?: { owner: string; taskId: string; taskRevision: number; updatedAt: string };
      }
  );

/** A previously authorized due prompt, independent of any calendar reservation.
 * Device preferences, assignment and delivery eligibility belong to the caller. */
export type DuePrompt = Ref & {
  dueAt: string | null;
  state: "open" | "completed" | "cancelled" | "deleted";
  eligible: boolean;
};

/** Normalize iOS content.data.dueAt and macOS userInfo.occurrence to dueAt.
 * The reader must attest the queue origin even on iOS, which omits it from the ID. */
export type PendingDueAlert = Identity & {
  device: "ios" | "mac";
  kind: Kind;
  id: string;
  dueAt: string;
  identifier: string;
  activeReminder?: boolean;
  revision?: number | string;
  occurrenceId?: string;
};
type Input = Identity & {
  device: "ios" | "mac";
  scopes: readonly ("tasks:read" | "reminders:read")[];
  now: number;
  authorized: readonly AuthorizedOccurrence[];
  snapshots: readonly DuePrompt[];
  pending: readonly PendingDueAlert[];
  /** Lowercase SHA-256 hex of UTF-8 input, supplied by the host. */
  sha256: (input: string) => string;
};
type Resolution = Identity & {
  device: "ios" | "mac";
  taskId: string;
  occurrenceId: string;
  revision: number;
  reminders: { id: string; updatedAt: string }[];
  cancel: string[];
  schedule: PendingDueAlert | null;
};
type Unresolved = {
  kind: Kind;
  id: string;
  reason: "unmapped" | "stale" | "ambiguous" | "native_timing";
};

const key = ({ kind, id }: { kind: Kind; id: string }) => `${kind}:${id}`;
const sameOwner = (a: Identity, b: Identity) => a.owner === b.owner && a.serverUrl === b.serverUrl;
const iso = (s: unknown): s is string =>
  typeof s === "string" &&
  s.length <= 64 &&
  isoDateTimeSchema.safeParse(s).success &&
  Number.isFinite(Date.parse(s));
const revisionNumber = (value: string | number) =>
  typeof value === "number" ? value : iso(value) ? Date.parse(value) : NaN;

function identifier(input: Input, kind: Kind, id: string, dueAt: string) {
  if (input.device === "ios") return ["personal-os", "due", input.owner, kind, id].join(".");
  // Models.swift hashes the exact serialized deadline, before quiet-hour adjustment.
  const digest = input.sha256([`${input.serverUrl}|${input.owner}`, kind, id, dueAt].join("\0"));
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid native alert digest.");
  return `personal-os.${digest}`;
}

function current(input: Input, ref: Ref) {
  const revision = revisionNumber(ref.revision);
  if (!Number.isSafeInteger(revision) || (ref.kind === "task" && revision < 1)) return null;
  let found: DuePrompt | undefined;
  for (const row of input.snapshots) {
    if (!sameOwner(input, row) || key(row) !== key(ref)) continue;
    if (typeof row.revision !== typeof ref.revision) return null;
    if (revisionNumber(row.revision) < revision) continue;
    if (row.revision !== ref.revision || (row.dueAt !== null && !iso(row.dueAt))) return null;
    if (
      found &&
      (row.dueAt !== found.dueAt || row.state !== found.state || row.eligible !== found.eligible)
    )
      return null;
    found = row;
  }
  return found;
}

function occurrenceId(ref: AuthorizedOccurrence & { kind: "task" }) {
  const link = ref.binding;
  if (link === "local") return `task:${ref.id}`;
  if (
    !link ||
    link.userId !== ref.owner ||
    link.taskId !== ref.id ||
    !Number.isSafeInteger(link.taskRevision) ||
    link.taskRevision < 1 ||
    link.taskRevision > ref.revision ||
    !idSchema.safeParse(link.occurrenceId).success
  )
    return null;
  return link.occurrenceId.toLowerCase();
}

function canonicalID(device: Input["device"], id: string) {
  // As in canonicalNotificationID, preserve the OS request's original ID
  // when canceling, but prefer a current-prefix request for a matching pair.
  if (device === "mac" && /^[^.]+\.[0-9a-f]{64}$/.test(id)) return `personal-os.${id.slice(-64)}`;
  return id;
}

function reconcileDevice(
  input: Input,
  members: DuePrompt[],
  occurrence: string,
  desired: PendingDueAlert | null,
) {
  const pending = new Map<string, PendingDueAlert>();
  const protectedIds = new Set<string>();
  for (const alert of input.pending) {
    if (alert.device !== input.device) continue;
    const member = members.find((candidate) => key(candidate) === key(alert));
    if (!sameOwner(input, alert) || !member) {
      protectedIds.add(alert.identifier);
      continue;
    }
    // Active Mac reminders share the ordinary identifier namespace. Their
    // controller owns them. Never replace their fallback with an ordinary alert.
    if (alert.activeReminder) return null;
    if (!iso(alert.dueAt)) return null;
    const native = identifier(input, alert.kind, alert.id, alert.dueAt);
    if (canonicalID(input.device, alert.identifier) !== native) {
      if (alert.identifier.endsWith(".snooze")) continue;
      if (
        alert.identifier.startsWith("personal-os.due.") ||
        /^personal-os\.[0-9a-f]{64}$/.test(alert.identifier)
      )
        return null;
      continue;
    }
    const previous = pending.get(alert.identifier);
    if (
      (alert.revision === member.revision && alert.dueAt !== member.dueAt) ||
      (alert.occurrenceId !== undefined && alert.occurrenceId !== occurrence) ||
      (alert.revision !== undefined &&
        (typeof alert.revision !== typeof member.revision ||
          !(revisionNumber(alert.revision) <= revisionNumber(member.revision)))) ||
      (previous && previous.dueAt !== alert.dueAt)
    )
      return null;
    pending.set(alert.identifier, alert);
  }
  if (
    (desired && protectedIds.has(desired.identifier)) ||
    [...pending.keys()].some((id) => protectedIds.has(id))
  )
    return null;
  const ids = [...pending.keys()].sort();
  const keep =
    desired &&
    ids.filter(
      (id) =>
        canonicalID(input.device, id) === desired.identifier &&
        pending.get(id)?.dueAt === desired.dueAt,
    );
  const kept = keep?.find((id) => id === desired?.identifier) ?? keep?.[0];
  return { cancel: ids.filter((id) => id !== kept), schedule: kept ? null : desired };
}

/** One complete authorized slice of one device inventory. Report proposed changes
 * only. Missing rows never imply deletion. Re-read authority and revision before
 * applying any proposal, and cancel obsolete IDs before scheduling replacements. */
export function rehearseTaskOccurrences(input: Input) {
  if (
    input.authorized.length > 100 ||
    input.snapshots.length > 256 ||
    input.pending.length > 256 ||
    !Number.isFinite(input.now) ||
    !input.owner ||
    !input.serverUrl
  )
    throw new RangeError("Invalid occurrence snapshot.");
  const refs = input.authorized
    .filter(
      (ref) =>
        sameOwner(input, ref) &&
        input.scopes.includes(ref.kind === "task" ? "tasks:read" : "reminders:read"),
    )
    .sort((a, b) => key(a).localeCompare(key(b)));
  const unresolved: Unresolved[] = [];
  const plans: Resolution[] = [];
  const reject = (ref: Ref, reason: Unresolved["reason"]) => {
    unresolved.push({ kind: ref.kind, id: ref.id, reason });
  };
  const unique = new Map<string, AuthorizedOccurrence>();
  const duplicates = new Set<string>();
  for (const ref of refs) {
    if (unique.has(key(ref))) duplicates.add(key(ref));
    unique.set(key(ref), ref);
  }
  const blocked = new Set<string>();
  // A verified crosswalk can outlive permission to read the Reminder. Use only
  // its task-side identity as a veto. Never inspect the withdrawn Reminder's
  // payload, expose its ID or cancel its alert to make room for a replacement.
  const withheld = new Set<string>();
  if (!input.scopes.includes("reminders:read")) {
    for (const ref of input.authorized) {
      if (
        ref.kind === "reminder" &&
        sameOwner(input, ref) &&
        ref.verifiedTarget?.owner === input.owner
      ) {
        withheld.add(ref.verifiedTarget.taskId);
      }
    }
  }
  // A duplicated alias may point to different tasks in either order. Suppress
  // both targets so a stale legacy prompt never sits beside a replacement.
  for (const ref of refs) {
    if (
      duplicates.has(key(ref)) &&
      ref.kind === "reminder" &&
      ref.verifiedTarget?.owner === input.owner
    )
      blocked.add(ref.verifiedTarget.taskId);
  }
  const tasks = new Map<
    string,
    {
      ref: AuthorizedOccurrence & { kind: "task" };
      row: DuePrompt;
      occurrence: string;
      aliases: DuePrompt[];
    }
  >();
  for (const ref of unique.values()) {
    if (duplicates.has(key(ref)) || !/^[a-zA-Z0-9-]{1,100}$/.test(ref.id)) {
      reject(ref, "ambiguous");
      continue;
    }
    const row = current(input, ref);
    if (!row) {
      reject(ref, "stale");
      continue;
    }
    if (ref.kind === "task") {
      const occurrence = occurrenceId(ref);
      if (!occurrence) {
        reject(ref, "unmapped");
        continue;
      }
      tasks.set(ref.id, { ref, row, occurrence, aliases: [] });
    }
  }
  for (const ref of unique.values()) {
    if (ref.kind !== "reminder") continue;
    if (unresolved.some((r) => key(r) === key(ref))) {
      if (ref.verifiedTarget?.owner === input.owner) blocked.add(ref.verifiedTarget.taskId);
      continue;
    }
    const link = ref.verifiedTarget;
    const target = link && tasks.get(link.taskId);
    const row = current(input, ref);
    if (!link || !target || !row) {
      reject(ref, "unmapped");
      continue;
    }
    if (
      link.owner !== ref.owner ||
      link.updatedAt !== ref.revision ||
      target.ref.revision !== link.taskRevision ||
      row.dueAt !== target.row.dueAt ||
      row.state !== target.row.state ||
      row.eligible !== target.row.eligible
    ) {
      blocked.add(link.taskId);
      reject(ref, "stale");
      continue;
    }
    target.aliases.push(row);
  }

  for (const { ref, row, occurrence, aliases } of tasks.values()) {
    if (
      blocked.has(ref.id) ||
      [...tasks.values()].some((t) => t.ref.id !== ref.id && t.occurrence === occurrence)
    ) {
      for (const member of [row, ...aliases]) reject(member, "ambiguous");
      continue;
    }
    const members = [row, ...aliases];
    const due = row.state === "open" && row.eligible && row.dueAt ? Date.parse(row.dueAt) : null;
    // Models.swift allows a minute of lateness. The Mac also shifts fireAt
    // through quiet hours independently of the original dueAt. Let its planner
    // decide whether to deliver or summarize an outstanding current prompt.
    if (
      input.device === "mac" &&
      due !== null &&
      due <= input.now &&
      (due >= input.now - 60_000 ||
        input.pending.some(
          (alert) =>
            alert.device === "mac" &&
            sameOwner(input, alert) &&
            members.some((member) => key(member) === key(alert)) &&
            alert.dueAt === row.dueAt,
        ))
    ) {
      for (const member of members) reject(member, "native_timing");
      continue;
    }
    const desired =
      due !== null && due > input.now && row.dueAt
        ? {
            owner: input.owner,
            serverUrl: input.serverUrl,
            device: input.device,
            kind: ref.kind,
            id: ref.id,
            dueAt: row.dueAt,
            identifier: identifier(input, ref.kind, ref.id, row.dueAt),
            occurrenceId: occurrence,
            revision: ref.revision,
          }
        : null;
    const changes = reconcileDevice(input, members, occurrence, desired);
    if (!changes) {
      for (const member of members) reject(member, "stale");
      continue;
    }
    if (changes.schedule && withheld.has(ref.id)) {
      reject(ref, "ambiguous");
      continue;
    }
    plans.push({
      owner: input.owner,
      serverUrl: input.serverUrl,
      device: input.device,
      taskId: ref.id,
      revision: ref.revision,
      occurrenceId: occurrence,
      reminders: aliases.map((r) => ({ id: r.id, updatedAt: String(r.revision) })),
      ...changes,
    });
  }
  return { plans, unresolved };
}
