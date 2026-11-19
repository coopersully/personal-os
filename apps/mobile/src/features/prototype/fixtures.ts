import { reminderSchema, taskSchema } from "@personal-os/domain";
import { Platform } from "react-native";
import { collectionFixture } from "./collection-fixture";
import snapshots from "./fixture-data";
import { ritualFixture } from "./ritual-fixture";
import { settingsFixture } from "./settings-fixture";
import { projectFixtureTasks } from "./task-projection";

export const browserFixtures =
  Platform.OS === "web" && process.env.EXPO_PUBLIC_MOBILE_PROTOTYPE === "1";

export const fixtureStorage = {
  read: async () => (globalThis.location?.pathname === "/sign-in" ? null : "prototype"),
  write: async (_token: string | null) => {},
};

let user = {
  ...snapshots["/v1/me"].user,
  id: "12345678-1234-4234-8234-123456789001",
  displayName: "Alex Morgan",
  planningTimezone: "America/New_York",
  email: "alex@example.test",
};
const id = "12345678-1234-4234-8234-123456789012";
const date = new Date().toISOString();
const initialTask = {
  ...snapshots["/v1/tasks"].items[0],
  id,
  title: "Review the launch checklist and share final notes with the team",
  notes: "Check the release checklist, record any open questions, and send an update.",
  lifecycle: "open",
  priority: "high",
  dueAt: new Date(Date.now() - 3600000).toISOString(),
  createdAt: date,
  updatedAt: date,
  tags: [],
  revision: 1,
  listId: snapshots["/v1/task-lists"].items[0]?.id ?? null,
  projectId: null,
  deletedAt: null as string | null,
  source: { provider: "local", remoteId: id, revision: "1", sourceType: "task", accountId: null },
};
const tasks = [
  { ...initialTask },
  ...snapshots["/v1/tasks"].items.slice(1).map((record) => ({ ...initialTask, ...record })),
];
const initialParams = new URLSearchParams(globalThis.location?.search);
const initialScenario =
  initialParams.get("taskFixture") ?? initialParams.get("fixtureState") ?? "populated";
const longList = Array.from({ length: 26 }, (_, index) => {
  const id = `12345678-1234-4234-8234-${String(index + 1).padStart(12, "0")}`;
  return {
    ...initialTask,
    id,
    source: { ...initialTask.source, remoteId: id },
    title: `Review launch checklist item ${index + 1} and record the next action`,
  };
});
const collections = {
  "task-lists": structuredClone(snapshots["/v1/task-lists"]),
  "task-projects": structuredClone(snapshots["/v1/task-projects"]),
  reminders: structuredClone(snapshots["/v1/reminders"]),
};
const failedReads = new Set<string>();
const page = (items: unknown[] = []) => ({ items, nextCursor: null });

export const fixtureFetch: typeof fetch = async (input, init) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  const path = url.pathname;
  const method = init?.method ?? "GET";
  const scenario =
    new URLSearchParams(globalThis.location?.search).get("taskFixture") ??
    new URLSearchParams(globalThis.location?.search).get("fixtureState") ??
    initialScenario;
  if (path === "/v1/auth/login" && method === "POST")
    return Response.json({ sessionToken: "prototype", user });
  if (path === "/v1/auth/recovery" && method === "POST") return new Response(null, { status: 204 });
  if (path === "/v1/me" || path === "/v1/setup") {
    if (method === "PATCH" && typeof init?.body === "string") {
      const input = JSON.parse(init.body);
      if (path === "/v1/setup") {
        const { action, ...changes } = input;
        user = {
          ...user,
          setup: {
            ...user.setup,
            ...changes,
            ...(action === "complete"
              ? { status: "completed", completedAt: new Date().toISOString() }
              : {}),
            ...(action === "dismiss"
              ? { status: "dismissed", dismissedAt: new Date().toISOString() }
              : {}),
          },
        };
      } else user = { ...user, ...input };
    }
    return Response.json({ user });
  }
  if (
    /^\/v1\/workspaces\/[^/]+\/settings$/.test(path) &&
    method === "PATCH" &&
    typeof init?.body === "string"
  ) {
    const store = snapshots as Record<string, unknown>;
    const current = store[path] as { revision: number; preferences: object };
    const patch = JSON.parse(init.body);
    if (patch.expectedRevision !== current.revision)
      return Response.json(
        { message: "Settings changed. Refresh and try again." },
        { status: 409 },
      );
    store[path] = {
      ...current,
      revision: current.revision + 1,
      preferences: { ...current.preferences, ...patch.preferences },
    };
    return Response.json(store[path]);
  }
  if (path === "/v1/native-push/events/fixture")
    return Response.json({
      destination: "finance_attention",
      audience: "prototype",
      detail: {
        title: "Review your popup purchase",
        summary: "Choose a category for the $78.25 purchase.",
        status: "open",
        webPath: "/finances/review",
        webUrl: `${globalThis.location.origin}/finances/assistant`,
      },
    });
  const fixtureState = new URLSearchParams(globalThis.location?.search).get("fixtureState");
  if (method === "GET" && fixtureState === "loading") return new Promise<Response>(() => {});
  if (method === "GET" && fixtureState === "error" && !failedReads.has(path)) {
    failedReads.add(path);
    return Response.json({ message: "Unable to load this preview. Try again." }, { status: 503 });
  }
  const ritual = ritualFixture(path, init, url.searchParams);
  if (ritual) return ritual;
  if (path.startsWith("/v1/tasks") || path === "/v1/task-workspace" || path === "/v1/reminders") {
    if (scenario === "loading") return new Promise<Response>(() => {});
    if (
      method === "GET" &&
      scenario === "error" &&
      fixtureState !== "error" &&
      !failedReads.has(path)
    ) {
      failedReads.add(path);
      return Response.json({ message: "Fixture request failed" }, { status: 503 });
    }
  }
  if (path === "/v1/task-workspace" && method === "GET") {
    const records = scenario === "empty" ? [] : scenario === "long-list" ? longList : tasks;
    const reminders =
      scenario === "empty" || scenario === "long-list" ? [] : collections.reminders.items;
    const items = projectFixtureTasks(
      records.map((record) => taskSchema.parse(record)),
      reminders.map((record) => reminderSchema.parse(record)),
      url.searchParams,
      user.planningTimezone,
    );
    return Response.json({ ...page(items), total: items.length });
  }

  const activeTasks = scenario === "long-list" ? longList : tasks;
  if (path === "/v1/tasks") {
    if (method === "POST" && typeof init?.body === "string") {
      const record = {
        ...initialTask,
        ...JSON.parse(init.body),
        id: crypto.randomUUID(),
        revision: 1,
      };
      activeTasks.push(record);
      return Response.json({ task: record });
    }
    const lifecycle = url.searchParams.get("lifecycle");
    return Response.json(
      page(
        scenario === "empty"
          ? []
          : activeTasks.filter(
              (record) => !record.deletedAt && (!lifecycle || lifecycle === record.lifecycle),
            ),
      ),
    );
  }
  const movePreview = path.match(/^\/v1\/tasks\/([^/]+)\/move\/preview$/);
  if (movePreview && method === "POST") {
    const task = activeTasks.find((record) => record.id === movePreview[1]);
    const input = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const destination = collections["task-lists"].items.find(
      (list) => list.id === input.destinationListId,
    );
    const source = collections["task-lists"].items.find((list) => list.id === task?.listId);
    const project = collections["task-projects"].items.find(
      (item) => item.id === input.destinationProjectId,
    );
    if (!task || !destination || !source)
      return Response.json({ message: "Move destination unavailable" }, { status: 404 });
    return Response.json({
      preview: {
        taskId: task.id,
        taskRevision: task.revision,
        sourceListId: source.id,
        sourceListRevision: source.revision,
        sourceProjectId: task.projectId,
        destinationListId: destination.id,
        destinationListRevision: destination.revision,
        destinationProjectId: project?.id ?? null,
        destinationProjectRevision: project?.revision ?? null,
        detachedProjectId: task.projectId && task.projectId !== project?.id ? task.projectId : null,
        previewToken: `fixture-${task.id}-${task.revision}`,
      },
    });
  }
  const taskMatch = path.match(
    /^\/v1\/tasks\/([^/]+)(?:\/(complete|cancel|reopen|trash|restore|move))?$/,
  );
  if (taskMatch) {
    const index = activeTasks.findIndex((record) => record.id === taskMatch[1]);
    const current = activeTasks[index];
    if (!current) return Response.json({ message: "Task not found" }, { status: 404 });
    if (method !== "GET") {
      const action = taskMatch[2];
      const input = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      if (input.expectedRevision !== undefined && input.expectedRevision !== current.revision)
        return Response.json({ message: "Task changed. Refresh and try again." }, { status: 409 });
      const lifecycle =
        action === "complete"
          ? "completed"
          : action === "cancel"
            ? "cancelled"
            : action === "reopen"
              ? "open"
              : current.lifecycle;
      activeTasks[index] = {
        ...current,
        ...input,
        lifecycle,
        listId: action === "move" ? input.destinationListId : current.listId,
        projectId: action === "move" ? (input.destinationProjectId ?? null) : current.projectId,
        cancelledAt:
          action === "cancel"
            ? new Date().toISOString()
            : action === "reopen"
              ? null
              : current.cancelledAt,
        completedAt:
          action === "complete"
            ? new Date().toISOString()
            : action === "reopen"
              ? null
              : current.completedAt,
        deletedAt:
          action === "trash"
            ? new Date().toISOString()
            : action === "restore"
              ? null
              : current.deletedAt,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
      };
    }
    return Response.json({ task: activeTasks[index] });
  }
  if (path === "/v1/finances/transactions" && method === "GET") {
    const accountId = url.searchParams.get("accountId");
    const pending = url.searchParams.get("pending");
    const search = url.searchParams.get("search")?.toLowerCase();
    const budgetId = url.searchParams.get("budgetId");
    const budget = snapshots["/v1/finances/budgets/status"].budgets.find(
      (item) => item.budget.id === budgetId,
    )?.budget;
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    return Response.json(
      page(
        snapshots[path].items.filter(
          (item) =>
            (!accountId || item.accountId === accountId) &&
            (pending === null || item.pending === (pending === "true")) &&
            (!search || item.merchant.toLowerCase().includes(search)) &&
            (!budget || item.category === budget.category) &&
            (!from || item.date >= from) &&
            (!to || item.date <= to),
        ),
      ),
    );
  }
  if (method === "GET" && fixtureState === "empty") {
    const emptyKeys: Record<string, string> = {
      "/v1/goals": "goals",
      "/v1/motives": "motives",
      "/v1/connectors": "accounts",
      "/v1/calendars": "calendars",
      "/v1/mail/rules": "rules",
      "/v1/sessions": "sessions",
      "/v1/invitations": "invitations",
      "/v1/audit": "events",
      "/v1/access-tokens": "tokens",
      "/v1/oauth/clients": "clients",
      "/v1/task-lists": "items",
      "/v1/task-projects": "items",
      "/v1/finances/activity": "entries",
      "/v1/finances/review": "reviews",
    };
    const key = emptyKeys[path];
    if (key)
      return Response.json({
        ...((snapshots as Record<string, object>)[path] ?? {}),
        [key]: [],
        nextCursor: null,
      });
  }
  const collection = collectionFixture(path, init, collections);
  if (collection) return collection;
  if (path === "/v1/finances/profile" && method === "PATCH" && typeof init?.body === "string") {
    const current = snapshots["/v1/finances/profile/current"];
    const input = JSON.parse(init.body);
    current.data = { ...current.data, ...input.changes, version: current.data.version + 1 };
    return Response.json(current);
  }
  const transactionId = path.match(/^\/v1\/finances\/transactions\/([^/]+)$/)?.[1];
  if (transactionId && method === "PATCH" && typeof init?.body === "string") {
    const rows = snapshots["/v1/finances/transactions"].items;
    const index = rows.findIndex((item) => item.id === transactionId);
    const current = rows[index];
    if (!current) return Response.json({ message: "Transaction not found" }, { status: 404 });
    const next = { ...current, ...JSON.parse(init.body), updatedAt: new Date().toISOString() };
    rows[index] = next;
    const detail = (snapshots as Record<string, { data?: unknown }>)[path];
    if (detail) detail.data = next;
    return Response.json({ transaction: next });
  }
  if (path === "/v1/finances/budgets" && method === "POST" && typeof init?.body === "string") {
    const input = JSON.parse(init.body);
    const entry = snapshots["/v1/finances/budgets/status"].budgets.find(
      (item) => item.budget.id === input.budgetId,
    );
    if (!entry) return Response.json({ message: "Budget not found" }, { status: 404 });
    entry.budget = { ...entry.budget, ...input, updatedAt: new Date().toISOString() };
    return Response.json({ budget: entry.budget });
  }
  if (path === "/v1/weather/locations" && method === "GET") {
    const locations = [
      {
        label: "New York, New York, United States",
        coordinates: { latitude: 40.7128, longitude: -74.006 },
        timezone: "America/New_York",
      },
      {
        label: "Chicago, Illinois, United States",
        coordinates: { latitude: 41.8781, longitude: -87.6298 },
        timezone: "America/Chicago",
      },
      {
        label: "London, England, United Kingdom",
        coordinates: { latitude: 51.5072, longitude: -0.1276 },
        timezone: "Europe/London",
      },
    ];
    return Response.json({
      locations: locations.filter((location) =>
        location.label.toLowerCase().includes((url.searchParams.get("query") ?? "").toLowerCase()),
      ),
    });
  }
  const settings = settingsFixture(path, init);
  if (settings) return settings;
  const snapshot: unknown = (snapshots as Record<string, unknown>)[path];
  if (method === "GET" && snapshot !== undefined) return Response.json(snapshot);
  if (path === "/v1/finances/spending/transactions" && method === "POST") {
    const spending = snapshots["/v1/finances/spending"].spending;
    const input = typeof init?.body === "string" ? JSON.parse(init.body) : {};
    const scope = input.filter?.query?.scope ?? spending.snapshot.scope;
    const contributions = spending.snapshot.contributions.filter(
      (entry) =>
        entry.date >= scope.from &&
        entry.date <= scope.through &&
        (!scope.accountIds || scope.accountIds.includes(entry.accountId)) &&
        (!scope.categoryIds || scope.categoryIds.includes(entry.categoryId)),
    );
    const ids = new Set(contributions.map((entry) => entry.transactionId));
    const items = snapshots["/v1/finances/transactions"].items.filter((entry) => ids.has(entry.id));
    return Response.json({
      items,
      nextCursor: null,
      scope,
      referenceRevision: spending.referenceRevision,
      contributions,
      totalTransactions: items.length,
      netCents: contributions.reduce((total, entry) => total + entry.netCents, 0),
    });
  }
  if (method === "GET" && ["/v1/task-lists", "/v1/task-projects", "/v1/reminders"].includes(path)) {
    return Response.json(page());
  }
  if (method === "GET" && /^\/v1\/workspaces\/[^/]+\/settings$/.test(path)) {
    return Response.json({ revision: 1, preferences: {} });
  }
  return Response.json({ message: "This request has no prototype fixture." }, { status: 501 });
};
