import type { RitualResponse } from "@personal-os/domain";

export type ObservationDefinition = {
  id: string;
  kind: "yes_no" | "count" | "duration" | "rating" | "quantity" | "text";
  unit: string | null;
  sensitive: boolean;
  /** Authoritative tracker metadata retained until historical privacy migration completes. */
  historicalSensitive: boolean;
};
type Source = { kind: "chart" | "direct" | "timer"; id: string };
type Revision = {
  revision: number;
  requestId: string;
  actorId: string;
  value: string | number | boolean;
  observedAt: string;
  recordedAt: string;
  timeZone: string;
  source: Source;
  sourceRevision: number;
};
type SourceBinding = Source & { revision: number; requestId: string; fingerprint: string };
export type ObservationRecord = {
  id: string;
  ownerId: string;
  definition: ObservationDefinition;
  revision: number;
  sources: SourceBinding[];
  history: Revision[];
  erased: boolean;
  /** Trash hides a record from history and totals until restored; absent on older rows. */
  trashed?: boolean;
};
/** Caller must load and persist this state in one owner-locked transaction. No in-memory singleton. */
export type ObservationState = { records: ObservationRecord[] };
type RecordCommand = {
  kind: "record";
  ownerId: string;
  definition: ObservationDefinition;
  source: Source;
  sourceRevision: number;
  requestId: string;
  actorId: string;
  value: string | number | boolean;
  observedAt: string;
  recordedAt: string;
  timeZone: string;
  linkedObservationId?: string;
  expectedRevision?: number;
};
export type ObservationCommand =
  | RecordCommand
  | { kind: "draft"; ownerId: string }
  | RevisionCommand<"erase">
  | RevisionCommand<"trash">
  | RevisionCommand<"restore">;
type RevisionCommand<Kind extends string> = {
  kind: Kind;
  id: string;
  requestId: string;
  expectedRevision: number;
};

/** A chart answer's response ID changes on edits; the owner/occurrence/step binding does not. */
export function chartObservation(input: {
  ownerId: string;
  occurrenceId: string;
  stepId: string;
  sourceRevision: number;
  definition: ObservationDefinition;
  actorId: string;
  timeZone: string;
  response: RitualResponse;
  /** Explicit answer mapping; a legacy completion checkbox is not a yes/no observation. */
  explicitYesNo?: true;
}): ObservationCommand {
  if (input.response.stepId !== input.stepId) throw new Error("Chart step mismatch");
  if (!input.response.submitted) return { kind: "draft", ownerId: input.ownerId };
  const { definition, response } = input;
  let value: string | boolean | number = response.value;
  if (definition.kind === "yes_no") {
    if (!input.explicitYesNo) throw new Error("Explicit yes/no mapping required");
    if (typeof value !== "boolean") throw new Error("Expected yes/no answer");
  } else if (definition.kind === "text") {
    if (typeof value !== "string") throw new Error("Expected text answer");
  } else {
    if (typeof value !== "string" || value.trim() === "") throw new Error("Expected number");
    value = Number(value);
    if (!Number.isFinite(value)) throw new Error("Expected finite number");
  }
  return {
    kind: "record",
    ownerId: input.ownerId,
    definition,
    source: { kind: "chart", id: JSON.stringify([input.occurrenceId, input.stepId]) },
    sourceRevision: input.sourceRevision,
    requestId: response.requestId,
    actorId: input.actorId,
    value,
    observedAt: response.observedAt,
    recordedAt: response.recordedAt,
    timeZone: input.timeZone,
  };
}

function validate(command: RecordCommand): void {
  const { definition, value } = command;
  if (!Number.isInteger(command.sourceRevision) || command.sourceRevision < 1)
    throw new Error("Invalid source revision");
  if (!command.source.id || !definition.id || !command.requestId)
    throw new Error("Missing identity");
  if (
    !Number.isFinite(Date.parse(command.observedAt)) ||
    !Number.isFinite(Date.parse(command.recordedAt))
  )
    throw new Error("Invalid observation time");
  new Intl.DateTimeFormat("en", { timeZone: command.timeZone });
  if (definition.kind === "yes_no") {
    if (typeof value !== "boolean" || definition.unit !== null) throw new Error("Invalid yes/no");
  } else if (definition.kind === "text") {
    if (typeof value !== "string" || value.length > 5000 || definition.unit !== null)
      throw new Error("Invalid text");
  } else {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Invalid number");
    if ((definition.kind === "duration" || definition.kind === "count") && value < 0)
      throw new Error("Negative count or duration");
    if (definition.kind === "count" && !Number.isInteger(value)) throw new Error("Invalid count");
    if (
      (definition.kind === "quantity" || definition.kind === "duration") &&
      !definition.unit?.trim()
    )
      throw new Error("Missing unit");
  }
}

/** Erasure wins over recovered replicas, regardless of input order. Never select by timestamp. */
function ownerRecords(state: ObservationState, ownerId: string): ObservationRecord[] {
  const records = state.records.filter((entry) => entry.ownerId === ownerId);
  const erased = records.filter((entry) => entry.erased);
  const ids = new Set(erased.map((entry) => entry.id));
  const sources = new Set(
    erased.flatMap((entry) =>
      entry.sources.map((source) => JSON.stringify([source.kind, source.id])),
    ),
  );
  for (const entry of records) {
    if (
      !entry.erased &&
      (ids.has(entry.id) ||
        entry.sources.some((source) => sources.has(JSON.stringify([source.kind, source.id])))) &&
      entry.sources.some((source) => !sources.has(JSON.stringify([source.kind, source.id])))
    )
      throw new Error("Observation unavailable");
  }
  const retained = records.filter(
    (entry) =>
      entry.erased ||
      (!ids.has(entry.id) &&
        !entry.sources.some((source) => sources.has(JSON.stringify([source.kind, source.id])))),
  );
  const seenIds = new Map<string, string>();
  const seenSources = new Set<string>();
  return retained.filter((entry) => {
    const serialized = JSON.stringify(entry);
    const prior = seenIds.get(entry.id);
    if (prior !== undefined) {
      if (prior === serialized) return false;
      throw new Error("Observation unavailable");
    }
    seenIds.set(entry.id, serialized);
    for (const source of entry.sources) {
      const key = JSON.stringify([source.kind, source.id]);
      if (seenSources.has(key)) throw new Error("Observation unavailable");
      seenSources.add(key);
    }
    return true;
  });
}

/** Pure transactional adapter. Durable storage and the I1 verified actor/grant boundary remain caller-owned. */
export function applyObservation(
  state: ObservationState,
  command: ObservationCommand,
  context: {
    ownerId: string;
    actorId: string;
    writableTrackerIds: readonly string[];
    trackerDefinitions: readonly ObservationDefinition[];
    sensitiveTrackerIds: readonly string[];
  },
): ObservationState {
  if (command.kind === "draft") {
    if (command.ownerId !== context.ownerId) throw new Error("Observation owner mismatch");
    return state;
  }
  if (command.kind === "record" && command.ownerId !== context.ownerId)
    throw new Error("Observation owner mismatch");
  // Current authority precedes recovered-state inspection; denied writes reveal no replica state.
  const requestedIds =
    command.kind === "record"
      ? [command.definition.id]
      : [
          ...new Set(
            state.records
              .filter((entry) => entry.ownerId === context.ownerId && entry.id === command.id)
              .map((entry) => entry.definition.id),
          ),
        ];
  if (!requestedIds.length) throw new Error("Tracker write denied");
  for (const id of requestedIds) {
    const tracker = context.trackerDefinitions.find((entry) => entry.id === id);
    if (
      !tracker ||
      typeof tracker.historicalSensitive !== "boolean" ||
      !context.writableTrackerIds.includes(id)
    )
      throw new Error("Tracker write denied");
    if (
      (tracker.sensitive || tracker.historicalSensitive) &&
      context.actorId !== context.ownerId &&
      !context.sensitiveTrackerIds.includes(id)
    )
      throw new Error("Sensitive tracker write denied");
  }
  const related = state.records.filter(
    (entry) =>
      entry.ownerId === context.ownerId &&
      (command.kind !== "record"
        ? entry.id === command.id
        : entry.sources.some(
            (source) => source.kind === command.source.kind && source.id === command.source.id,
          ) || entry.id === command.linkedObservationId),
  );
  const affected = new Set(related.map((entry) => entry.definition.id));
  if (command.kind === "record") affected.add(command.definition.id);
  const scoped = state.records.filter(
    (entry) => entry.ownerId === context.ownerId && affected.has(entry.definition.id),
  );
  const canonical = ownerRecords({ records: scoped }, context.ownerId);
  if (canonical.length !== scoped.length) {
    const scopedSet = new Set(scoped);
    const included = new Set(canonical);
    state = {
      records: state.records.filter((entry) => !scopedSet.has(entry) || included.delete(entry)),
    };
  }
  const record =
    command.kind !== "record"
      ? state.records.find((entry) => entry.id === command.id && entry.ownerId === context.ownerId)
      : state.records.find(
          (entry) =>
            entry.ownerId === context.ownerId &&
            entry.sources.some(
              (source) => source.kind === command.source.kind && source.id === command.source.id,
            ),
        );
  const linked =
    command.kind === "record" && command.linkedObservationId
      ? state.records.find(
          (entry) => entry.ownerId === context.ownerId && entry.id === command.linkedObservationId,
        )
      : undefined;
  if (command.kind === "record" && command.linkedObservationId && !linked)
    throw new Error("Observation unavailable");
  if (record && linked && record.id !== linked.id) throw new Error("Observation unavailable");
  const target = record ?? linked;
  // Validate the bound tracker before any erased-source replay shortcut or supplied-tracker grant.
  if (command.kind === "record" && target && target.definition.id !== command.definition.id)
    throw new Error("Observation unavailable");
  const trackerId = command.kind === "record" ? command.definition.id : target?.definition.id;
  const definition = context.trackerDefinitions.find((tracker) => tracker.id === trackerId);
  if (
    !definition ||
    typeof definition.historicalSensitive !== "boolean" ||
    !context.writableTrackerIds.includes(definition.id)
  )
    throw new Error("Tracker write denied");
  if (
    (definition.sensitive ||
      definition.historicalSensitive ||
      target?.definition.sensitive ||
      target?.definition.historicalSensitive) &&
    context.actorId !== context.ownerId &&
    !context.sensitiveTrackerIds.includes(definition.id)
  )
    throw new Error("Sensitive tracker write denied");
  if (
    command.kind === "record" &&
    (command.definition.kind !== definition.kind ||
      command.definition.unit !== definition.unit ||
      command.definition.sensitive !== definition.sensitive ||
      command.definition.historicalSensitive !== definition.historicalSensitive)
  )
    throw new Error("Authoritative tracker definition mismatch");
  if (command.kind === "erase") {
    if (!target) throw new Error("Observation unavailable");
    if (target.erased) return state;
    if (target.revision !== command.expectedRevision)
      throw new Error("Observation revision conflict");
    // Retain only source identities to suppress reimport; erase payloads and request fingerprints.
    const erased = {
      ...target,
      revision: target.revision + 1,
      erased: true,
      history: [],
      sources: target.sources.map((source) => ({ ...source, fingerprint: "", requestId: "" })),
    };
    return { records: state.records.map((entry) => (entry === target ? erased : entry)) };
  }
  if (command.kind === "trash" || command.kind === "restore") {
    if (!target || target.erased) throw new Error("Observation unavailable");
    const trashed = command.kind === "trash";
    // A retried trash or restore that already took effect is a no-op on every device.
    if (Boolean(target.trashed) === trashed) return state;
    if (target.revision !== command.expectedRevision)
      throw new Error("Observation revision conflict");
    const moved = { ...target, revision: target.revision + 1, trashed };
    return { records: state.records.map((entry) => (entry === target ? moved : entry)) };
  }
  if (target?.erased) {
    if (!record) throw new Error("Observation unavailable");
    return state;
  }
  if (!target && command.expectedRevision !== undefined)
    throw new Error("Observation revision conflict");
  validate(command);
  if (command.actorId !== context.actorId) throw new Error("Observation actor mismatch");
  if (
    target &&
    (target.definition.id !== definition.id ||
      target.definition.kind !== definition.kind ||
      target.definition.unit !== definition.unit ||
      target.definition.sensitive !== definition.sensitive)
  )
    throw new Error("Tracker type, unit or privacy changed; migrate explicitly");
  const previousRequest = state.records
    .filter((entry) => entry.ownerId === context.ownerId)
    .flatMap((entry) => entry.history.map((revision) => ({ entry, revision })))
    .find(({ revision }) => revision.requestId === command.requestId);
  if (previousRequest) {
    const prior = previousRequest.revision;
    if (
      previousRequest.entry.id !== target?.id ||
      prior.value !== command.value ||
      prior.observedAt !== command.observedAt ||
      prior.timeZone !== command.timeZone ||
      prior.actorId !== command.actorId ||
      prior.source.kind !== command.source.kind ||
      prior.source.id !== command.source.id
    )
      throw new Error("Observation retry payload changed");
    return state;
  }
  const fingerprint = JSON.stringify([
    command.value,
    command.observedAt,
    command.timeZone,
    command.actorId,
    command.definition,
  ]);
  const prior = target?.sources.find(
    (source) => source.kind === command.source.kind && source.id === command.source.id,
  );
  if (prior) {
    if (command.sourceRevision < prior.revision) throw new Error("Observation source stale");
    if (command.sourceRevision === prior.revision || command.requestId === prior.requestId) {
      if (fingerprint !== prior.fingerprint) throw new Error("Observation retry payload changed");
      return state;
    }
  }
  const latestSource = target?.history.at(-1)?.source;
  if (
    target &&
    latestSource &&
    (latestSource.kind !== command.source.kind || latestSource.id !== command.source.id) &&
    command.expectedRevision === undefined
  )
    throw new Error("Cross-source correction requires expected revision");
  if (
    target &&
    command.expectedRevision !== undefined &&
    target.revision !== command.expectedRevision
  )
    throw new Error("Observation revision conflict");
  if (linked && command.expectedRevision === undefined)
    throw new Error("Link requires expected revision");
  const revision = (target?.revision ?? 0) + 1;
  const entry: ObservationRecord = {
    id: target?.id ?? JSON.stringify([context.ownerId, command.source.kind, command.source.id]),
    ownerId: context.ownerId,
    definition: { ...definition },
    revision,
    sources: [
      ...(target?.sources.filter((source) => source !== prior) ?? []),
      {
        ...command.source,
        revision: command.sourceRevision,
        requestId: command.requestId,
        fingerprint,
      },
    ],
    history: [
      ...(target?.history ?? []),
      {
        revision,
        requestId: command.requestId,
        actorId: context.actorId,
        value: command.value,
        observedAt: command.observedAt,
        recordedAt: command.recordedAt,
        timeZone: command.timeZone,
        source: { ...command.source },
        sourceRevision: command.sourceRevision,
      },
    ],
    erased: false,
    // A correction to a trashed record stays in Trash; restore shows the latest value.
    ...(target?.trashed ? { trashed: true } : {}),
  };
  return {
    records: target
      ? state.records.map((old) => (old === target ? entry : old))
      : [...state.records, entry],
  };
}

/** Permission checks precede content search, expansion and aggregation. Never describe withheld data as zero. */
export function readObservationHistory(
  state: ObservationState,
  context: {
    ownerId: string;
    trackerIds: readonly string[];
    readableTrackerIds: readonly string[];
    /** Current authoritative definitions, not inferred from observation existence. */
    trackerDefinitions: readonly ObservationDefinition[];
    sensitiveTrackerIds: readonly string[];
    search?: string;
    /** active (default) excludes Trash; trash lists only trashed records; all is for export. */
    view?: "active" | "trash" | "all";
  },
) {
  const view = context.view ?? "active";
  const allowedDefinitions = context.trackerDefinitions.filter(
    (definition) =>
      context.trackerIds.includes(definition.id) &&
      context.readableTrackerIds.includes(definition.id) &&
      typeof definition.historicalSensitive === "boolean" &&
      (!(definition.sensitive || definition.historicalSensitive) ||
        context.sensitiveTrackerIds.includes(definition.id)),
  );
  const restricted = context.trackerIds.some(
    (id) => !allowedDefinitions.some((definition) => definition.id === id),
  );
  const permitted = ownerRecords(
    {
      records: state.records.filter(
        (entry) =>
          entry.ownerId === context.ownerId &&
          allowedDefinitions.some((definition) => definition.id === entry.definition.id),
      ),
    },
    context.ownerId,
  ).filter(
    (entry) => !entry.erased && (view === "all" || Boolean(entry.trashed) === (view === "trash")),
  );
  for (const entry of permitted) {
    const definition = allowedDefinitions.find(
      (definition) => definition.id === entry.definition.id,
    );
    if (
      definition?.kind !== entry.definition.kind ||
      definition?.unit !== entry.definition.unit ||
      (definition?.sensitive !== entry.definition.sensitive &&
        !(
          definition?.historicalSensitive &&
          context.sensitiveTrackerIds.includes(entry.definition.id)
        ))
    )
      throw new Error("Tracker definition changed; migrate type, unit and privacy explicitly");
  }
  const entries = permitted.flatMap((entry) => {
    const latest = entry.history.at(-1);
    if (
      !latest ||
      (context.search &&
        !String(latest.value).toLocaleLowerCase().includes(context.search.toLocaleLowerCase()))
    )
      return [];
    return [
      {
        ...latest,
        // Trash and restore advance the record without a new value revision; clients send this.
        revision: entry.revision,
        source: { ...latest.source },
        id: entry.id,
        trackerId: entry.definition.id,
        unit: entry.definition.unit,
        trashed: Boolean(entry.trashed),
        history: entry.history.map((revision) => ({ ...revision, source: { ...revision.source } })),
      },
    ];
  });
  // Numeric totals are only meaningful for a single tracker/unit, never mixed measures.
  const total =
    restricted ||
    view !== "active" ||
    context.trackerIds.length !== 1 ||
    allowedDefinitions.some(
      (definition) => definition.kind === "text" || definition.kind === "yes_no",
    )
      ? null
      : entries.reduce(
          (sum, entry) => sum + (typeof entry.value === "number" ? entry.value : 0),
          0,
        );
  return { entries, total, coverage: restricted ? ("restricted" as const) : ("complete" as const) };
}
