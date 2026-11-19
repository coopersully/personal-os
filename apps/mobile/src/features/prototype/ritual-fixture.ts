import type { RitualDefinition, RitualOccurrence, RitualState } from "@personal-os/domain";

const now = new Date().toISOString();
const definitions: RitualDefinition[] = (["morning", "night"] as const).map((kind) => ({
  id: kind,
  kind,
  title: kind === "morning" ? "Morning ritual" : "Evening ritual",
  enabled: true,
  enabledAt: now,
  time: kind === "morning" ? "07:00" : "21:00",
  timeZone: "UTC",
  revision: 1,
  steps: [
    { id: "water", kind: "checkbox", label: "Drink a glass of water" },
    { id: "reflection", kind: "short_text", label: "What is on your mind?" },
    { id: "pages", kind: "number", label: "How many pages did you read?" },
    { id: "time", kind: "time", label: "When did you put your phone away?" },
    { id: "date", kind: "date", label: "When will you review your notes?" },
    {
      id: "energy",
      kind: "multiple_choice",
      label: "How is your energy?",
      options: ["Low", "Steady", "High"],
    },
  ],
}));
let occurrence: RitualOccurrence | null = null;
const history: RitualOccurrence[] =
  new URLSearchParams(globalThis.location?.search).get("ritualFixture") === "history"
    ? (["completed", "skipped", "missed"] as const).map((status, index) => {
        const definition = definitions[index % 2];
        if (!definition) throw new Error("Missing ritual fixture definition");
        const dueAt = new Date(Date.now() - (index + 1) * 86400000).toISOString();
        return {
          id: `history-${index}`,
          ritualId: definition.id,
          definitionRevision: definition.revision,
          definition,
          timeZone: "UTC",
          scheduledLocalDate: dueAt.slice(0, 10),
          dueAt,
          expiresAt: new Date(Date.parse(dueAt) + 3600000).toISOString(),
          revision: 1,
          status,
          snoozedUntil: null,
          settledAt: dueAt,
          responses:
            status === "completed"
              ? definition.steps.map((step, n) => ({
                  id: `response-${index}-${n}`,
                  requestId: `response-${index}-${n}`,
                  stepId: step.id,
                  submitted: true,
                  value:
                    [true, "A calm start to the day.", "12", "21:30", dueAt.slice(0, 10), "Steady"][
                      n
                    ] ?? "",
                  observedAt: dueAt,
                  recordedAt: dueAt,
                }))
              : [],
          actions: [],
        };
      })
    : [];

export function resetRitualFixture(scenario: string) {
  occurrence = null;
  history.length = 0;
  localStorage.setItem("nohmi-prototype-ritual", scenario);
}

function state(): RitualState {
  return {
    definitions,
    current: occurrence,
    serverNow: now,
    snoozeCount: 0,
    streakCount: 4 + history.length,
    syncStatus: "saved",
  };
}

export function ritualFixture(
  path: string,
  init?: RequestInit,
  query = new URLSearchParams(),
): Response | undefined {
  if (!path.startsWith("/v1/rituals")) return undefined;
  const definitionIndex = definitions.findIndex((item) => path === `/v1/rituals/${item.kind}`);
  if (definitionIndex >= 0 && init?.method === "PUT" && typeof init.body === "string") {
    const previous = definitions[definitionIndex];
    if (!previous) return undefined;
    definitions[definitionIndex] = {
      ...previous,
      ...JSON.parse(init.body),
      revision: previous.revision + 1,
    };
    return Response.json(definitions[definitionIndex]);
  }
  if (path === "/v1/rituals") return Response.json({ rituals: definitions });
  if (path === "/v1/rituals/history") {
    const items = history
      .filter(
        (item) =>
          (!query.get("kind") || item.definition.kind === query.get("kind")) &&
          (!query.get("status") || item.status === query.get("status")) &&
          (!query.get("search") ||
            item.definition.title
              .toLowerCase()
              .includes((query.get("search") ?? "").toLowerCase())) &&
          (!query.get("dateFrom") || item.scheduledLocalDate >= (query.get("dateFrom") ?? "")) &&
          (!query.get("dateTo") || item.scheduledLocalDate <= (query.get("dateTo") ?? "9999")),
      )
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt) * (query.get("sort") === "oldest" ? 1 : -1));
    return Response.json({ items, nextCursor: null, total: items.length });
  }
  if (path === "/v1/rituals/current") {
    const scenario =
      new URLSearchParams(location.search).get("ritualFixture") ??
      localStorage.getItem("nohmi-prototype-ritual");
    const definition = definitions.find((item) => item.kind === scenario);
    if (!occurrence && definition && !history.length) {
      occurrence = {
        id: "prototype-ritual",
        ritualId: definition.id,
        definitionRevision: definition.revision,
        definition,
        timeZone: "UTC",
        scheduledLocalDate: now.slice(0, 10),
        dueAt: now,
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
        revision: 1,
        status: "pending",
        snoozedUntil: null,
        settledAt: null,
        responses: [],
        actions: [],
      };
    }
    return Response.json(state());
  }
  const responsePath = path.match(
    /^\/v1\/rituals\/occurrences\/prototype-ritual\/responses\/([^/]+)$/,
  );
  if (occurrence && responsePath && init?.method === "PUT" && typeof init.body === "string") {
    const stepId = decodeURIComponent(responsePath[1] ?? "");
    const input = JSON.parse(init.body);
    occurrence = {
      ...occurrence,
      revision: occurrence.revision + 1,
      responses: [
        ...occurrence.responses.filter((response) => response.stepId !== stepId),
        {
          id: input.requestId,
          requestId: input.requestId,
          stepId,
          submitted: input.submitted,
          value: input.value,
          observedAt: input.observedAt,
          recordedAt: new Date().toISOString(),
        },
      ],
    };
    return Response.json(state());
  }
  if (
    occurrence &&
    path === "/v1/rituals/occurrences/prototype-ritual/actions" &&
    init?.method === "POST"
  ) {
    history.push({ ...occurrence, status: "completed", settledAt: new Date().toISOString() });
    occurrence = null;
    return Response.json({ outcome: "applied", state: state() });
  }
  return undefined;
}
