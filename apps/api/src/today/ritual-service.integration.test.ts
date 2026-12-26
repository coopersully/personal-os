import { resolve } from "node:path";
import {
  activeReminderPreferences,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  ritualOccurrences,
  ritualRequests,
  users,
} from "@personal-os/database";
import type { RitualDefinitionInput, RitualTemplate } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createRitualService } from "./ritual-service.js";

type Context = {
  principal: Principal;
  requestId: string;
};
/** Definition fields without the identity the `save` helper supplies. */
type Settings = Omit<RitualDefinitionInput, "owner" | "template"> &
  Partial<Pick<RitualDefinitionInput, "owner" | "template">>;

describe.sequential("ritual account lifecycle", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let service: ReturnType<typeof createRitualService>;
  let clock = new Date("2026-09-29T12:00:00Z");
  const context = (): Context => ({
    principal: {
      actorId: userId,
      actorType: "user",
      scopes: new Set(["tracking:read", "tracking:write"]),
      userId,
    } satisfies Principal,
    requestId: crypto.randomUUID(),
  });
  const mutation = (revision: number) => ({
    requestId: crypto.randomUUID(),
    deviceId: "test",
    expectedRevision: revision,
    observedAt: clock.toISOString(),
  });
  /** The stored ID of a template ritual, when the account has one. */
  async function idOf(template: RitualTemplate, ctx: Context = context()) {
    const definitions = await service.list({ ...ctx, requestId: crypto.randomUUID() });
    return definitions.find((definition) => definition.template === template)?.id;
  }
  /** Save a Today template ritual at its existing ID, or a new one. */
  async function save(template: RitualTemplate, input: Settings, ctx: Context = context()) {
    const id = (await idOf(template, ctx)) ?? crypto.randomUUID();
    return service.saveDefinition(id, { ...input, owner: "today", template }, ctx);
  }
  async function clear(ctx: Context = context()) {
    for (const definition of await service.list(ctx)) await service.deleteData(definition.id, ctx);
  }
  async function account(email: string, planningTimezone = "America/New_York") {
    const [owner] = await database.db
      .insert(users)
      .values({ planningTimezone, displayName: "Ritual", email, passwordHash: "unused" })
      .returning();
    const base = context();
    return {
      ...base,
      principal: { ...base.principal, userId: owner!.id, actorId: owner!.id },
    } satisfies Context;
  }
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        planningTimezone: "America/New_York",
        displayName: "Ritual",
        email: "ritual@example.com",
        passwordHash: "unused",
      })
      .returning();
    userId = user!.id;
    service = createRitualService({ db: database.db, now: () => clock });
  }, 120000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  it("saves definitions, completes on the last answer and preserves partial history", async () => {
    const morning = await save("morning", {
      ...mutation(0),
      title: "Good morning",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        { id: "teeth", label: "Teeth", kind: "checkbox" },
        { id: "journal", label: "Journal", kind: "short_text" },
      ],
    });
    expect(morning).toMatchObject({
      revision: 1,
      owner: "today",
      template: "morning",
      trigger: "schedule",
      eventKind: null,
      windowEnds: "next_ritual",
      notify: true,
      liveActivity: true,
    });
    let state = await service.current(context());
    expect(state.current?.definition.title).toBe("Good morning");
    const id = state.current!.id;
    state = await service.saveResponse(
      id,
      "teeth",
      { ...mutation(state.current!.revision), value: true, submitted: true },
      context(),
    );
    expect(state.current?.status).toBe("pending");
    state = await service.saveResponse(
      id,
      "journal",
      { ...mutation(state.current!.revision), value: "Private draft", submitted: false },
      context(),
    );
    expect(state.current?.status).toBe("pending");
    state = await service.saveResponse(
      id,
      "journal",
      { ...mutation(state.current!.revision), value: "Private answer", submitted: true },
      context(),
    );
    expect(state.current?.status).toBe("completed");
    expect(state.current?.settledAt).toBe(clock.toISOString());
    const late = await service.act(
      id,
      { ...mutation(state.current!.revision), kind: "complete" },
      context(),
    );
    expect(late).toMatchObject({
      outcome: "conflict",
      state: { current: { status: "completed" } },
    });
    const foreign = {
      ...context(),
      principal: { ...context().principal, userId: crypto.randomUUID() },
    };
    await expect(
      service.saveResponse(id, "teeth", { ...mutation(1), value: true, submitted: true }, foreign),
    ).rejects.toThrow();
    const logs = await database.db.select().from(auditEvents).where(eq(auditEvents.userId, userId));
    expect(JSON.stringify(logs)).not.toContain("Private answer");
    expect(logs.map((log) => log.action)).toEqual(
      expect.arrayContaining([
        "ritual.definition_saved",
        "ritual.response_saved",
        "ritual.completed_by_answers",
        "ritual.complete",
      ]),
    );
    expect(logs.find((log) => log.action === "ritual.completed_by_answers")?.after).toMatchObject({
      occurrenceId: id,
    });
    expect(logs.find((log) => log.action === "ritual.complete")?.after).toMatchObject({
      occurrenceId: id,
      outcome: "conflict",
    });
    const history = await service.history(context(), { limit: 50 });
    expect(history.items[0]?.actions.map((a) => a.kind)).toEqual(["complete_applied"]);
  });
  it("expires unfinished work and skips only the current occurrence", async () => {
    clock = new Date("2026-09-30T12:00:00Z");
    let state = await service.current(context());
    expect(state.current?.status).toBe("pending");
    clock = new Date("2026-10-01T12:00:00Z");
    state = await service.current(context());
    expect(
      (await service.history(context(), { limit: 50 })).items.some((o) => o.status === "missed"),
    ).toBe(true);
    const result = await service.act(
      state.current!.id,
      { ...mutation(state.current!.revision), kind: "skip" },
      context(),
    );
    expect(result.state.current?.status).toBe("skipped");
    await service.deleteData((await idOf("morning"))!, context());
    expect((await service.history(context(), { limit: 50 })).items).toEqual([]);
  });
  it("keeps an open snapshot after rescheduling", async () => {
    clock = new Date("2026-10-03T12:00:00Z");
    const def = await save("morning", {
      ...mutation(0),
      title: "Start",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [{ id: "teeth", label: "Teeth", kind: "checkbox" }],
    });
    const original = (await service.current(context())).current;
    await save("morning", {
      ...mutation(def.revision),
      title: "Later",
      enabled: true,
      time: "18:00",
      timeZone: "America/New_York",
      steps: [{ id: "new", label: "New step", kind: "checkbox" }],
    });
    const state = await service.current(context());
    expect(state.current?.id).toBe(original?.id);
    expect(state.current?.definition.title).toBe("Start");
    expect(state.current?.status).toBe("pending");
  });
  it("filters history by ritual and local dates", async () => {
    expect(
      (await service.history(context(), { limit: 10, ritualId: crypto.randomUUID() })).items,
    ).toEqual([]);
    expect((await service.history(context(), { limit: 10, dateFrom: "2027-01-01" })).items).toEqual(
      [],
    );
    const morningId = (await idOf("morning"))!;
    const page = await service.history(context(), {
      limit: 10,
      ritualId: morningId,
      dateTo: "2026-10-03",
    });
    expect(page.items.length).toBeGreaterThan(0);
    expect(
      page.items.every(
        (o) =>
          o.ritualId === morningId &&
          o.definition.template === "morning" &&
          o.scheduledLocalDate <= "2026-10-03",
      ),
    ).toBe(true);
  });
  it("searches and filters the whole history before stable bidirectional pagination", async () => {
    const all = await service.history(context(), { limit: 100 });
    expect(all.total).toBe(all.items.length);
    const oldest = await service.history(context(), { limit: 100, sort: "oldest" });
    expect(oldest.items.map((item) => item.id)).toEqual(all.items.map((item) => item.id).reverse());
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.history(context(), { limit: 1, sort: "oldest", cursor });
      seen.push(...page.items.map((item) => item.id));
      expect(page.total).toBe(all.total);
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(oldest.items.map((item) => item.id));
    const label = all.items[0]!.definition.steps[0]!.label;
    const searched = await service.history(context(), { limit: 100, search: label });
    expect(searched.total).toBeGreaterThan(0);
    expect(
      searched.items.every((item) =>
        item.definition.steps.some((step) => step.label.includes(label)),
      ),
    ).toBe(true);
    expect(
      (await service.history(context(), { limit: 10, search: "%unlikely_literal%" })).total,
    ).toBe(0);
    const status = all.items[0]!.status;
    const filtered = await service.history(context(), { limit: 100, status });
    expect(filtered.items.every((item) => item.status === status)).toBe(true);
    const [other] = await database.db
      .insert(users)
      .values({ displayName: "Other", email: "history-other@example.com", passwordHash: "unused" })
      .returning();
    const ctx = context();
    ctx.principal.userId = other!.id;
    ctx.principal.actorId = other!.id;
    expect(await service.history(ctx, { limit: 10, search: label })).toEqual({
      items: [],
      total: 0,
      nextCursor: null,
    });
  });
  it("keeps today's open occurrence when its edited time is also already past", async () => {
    const current = (await service.current(context())).current!;
    const def = (await service.list(context()))[0]!;
    await save("morning", { ...def, ...mutation(def.revision), time: "07:00" });
    const after = (await service.current(context())).current!;
    expect(after.id).toBe(current.id);
    expect(after.status).toBe("pending");
    expect(after.definition).toEqual(current.definition);
  });
  it("deletion removes legacy private snapshots while preserving compact retries for the other ritual", async () => {
    const morning = (await service.list(context()))[0]!;
    await save("morning", {
      ...morning,
      ...mutation(morning.revision),
      title: "Private morning detail",
    });
    await save("evening", {
      ...mutation(0),
      title: "Evening",
      time: "21:00",
      enabled: true,
      timeZone: "America/New_York",
      steps: [{ id: "sleep", label: "Sleep", kind: "checkbox" }],
    });
    clock = new Date("2026-10-04T02:00:00Z");
    const state = await service.current(context());
    expect(state.current?.definition.template).toBe("evening");
    const input = { ...mutation(state.current!.revision), kind: "skip" as const };
    expect((await service.act(state.current!.id, input, context())).outcome).toBe("applied");
    await database.db.insert(ritualRequests).values({
      userId,
      ritualId: state.current!.ritualId,
      requestId: crypto.randomUUID(),
      fingerprint: "legacy",
      result: state,
    });
    await service.deleteData(morning.id, context());
    const saved = await database.db
      .select()
      .from(ritualRequests)
      .where(eq(ritualRequests.userId, userId));
    expect(JSON.stringify(saved)).not.toContain("Private morning detail");
    const replay = await service.act(state.current!.id, input, context());
    expect(replay.outcome).toBe("applied");
    expect(replay.state.definitions.some((d) => d.template === "morning")).toBe(false);
    expect(replay.state.current?.status).toBe("skipped");
    expect(replay.state.current?.actions.filter((a) => a.kind === "skip_pressed")).toHaveLength(1);
  });
  it("serializes competing completion and skip without reopening terminal history", async () => {
    await clear();
    await save("morning", {
      ...mutation(0),
      title: "Concurrent ritual",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        { id: "one", label: "One", kind: "checkbox" },
        { id: "two", label: "Two", kind: "checkbox", optional: true },
      ],
    });
    let current = (await service.current(context())).current!;
    const saved = await service.saveResponse(
      current.id,
      "one",
      { ...mutation(current.revision), value: true, submitted: true },
      context(),
    );
    current = saved.current!;
    expect(current.status).toBe("pending");
    const completion = { ...mutation(current.revision), kind: "complete" as const };
    const skip = { ...mutation(current.revision), kind: "skip" as const };
    const outcomes = await Promise.all([
      service.act(current.id, completion, context()),
      service.act(current.id, skip, context()),
    ]);
    const final = (await service.current(context())).current!;
    expect(["completed", "skipped"]).toContain(final.status);
    expect(outcomes.map((result) => result.outcome).sort()).toEqual(["applied", "conflict"]);
    expect(final.actions.filter((a) => a.kind === "skip_pressed")).toHaveLength(1);
    expect(final.responses).toHaveLength(1);
    const completionReplay = await service.act(current.id, completion, context());
    const skipReplay = await service.act(current.id, skip, context());
    expect(completionReplay.outcome).toBe(outcomes[0]!.outcome);
    expect(skipReplay.outcome).toBe(outcomes[1]!.outcome);
    expect(completionReplay.state.current).toEqual(final);
    expect(skipReplay.state.current).toEqual(final);
    await expect(
      service.saveResponse(
        current.id,
        "one",
        { ...mutation(final.revision), value: true, submitted: true },
        context(),
      ),
    ).rejects.toThrow(/changed/);
  });
  it("takes no answer for a Show step and finishes once the Decide step is done", async () => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    await save("morning", {
      ...mutation(0),
      title: "Morning check-in",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        {
          id: "glance",
          label: "Today at a glance",
          kind: "checkbox" as const,
          type: "show" as const,
          source: "today.glance" as const,
        },
        {
          id: "needs",
          label: "What needs you",
          kind: "checkbox" as const,
          type: "decide" as const,
          source: "today.needs_you" as const,
        },
      ],
    });
    const current = (await service.current(context())).current!;
    // Reading a Show step is saved as a tick, and never settles the choice still waiting.
    const read = await service.saveResponse(
      current.id,
      "glance",
      { ...mutation(current.revision), value: true, submitted: true },
      context(),
    );
    expect(read.current?.status).toBe("pending");
    const done = await service.saveResponse(
      current.id,
      "needs",
      { ...mutation(read.current!.revision), value: true, submitted: true },
      context(),
    );
    expect(done.current?.status).toBe("completed");
  });
  it.each([
    [true, "pending"],
    [undefined, "completed"],
  ])("waits for unread steps only when the client ticks them (%s)", async (tracks, status) => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    await save("morning", {
      ...mutation(0),
      title: "Morning check-in",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        { id: "look", label: "Look", kind: "checkbox", type: "show", source: "today.glance" },
        { id: "water", label: "Water", kind: "checkbox" },
      ],
    });
    const { current } = await service.current(context());
    const saved = await service.saveResponse(
      current!.id,
      "water",
      { ...mutation(current!.revision), value: true, submitted: true, tracksReading: tracks },
      context(),
    );
    expect(saved.current?.status).toBe(status);
  });
  it("counts a step as read only once its tick was submitted", async () => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    await save("morning", {
      ...mutation(0),
      title: "Morning check-in",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        { id: "look", label: "Look", kind: "checkbox", type: "show", source: "today.glance" },
        { id: "water", label: "Water", kind: "checkbox" },
      ],
    });
    let current = (await service.current(context())).current!;
    for (const [stepId, submitted, status] of [
      ["look", false, "pending"],
      ["water", true, "pending"],
      ["look", true, "completed"],
    ] as const) {
      const input = { ...mutation(current.revision), value: true, submitted, tracksReading: true };
      current = (await service.saveResponse(current.id, stepId, input, context())).current!;
      expect(current.status).toBe(status);
    }
  });
  it("finishes a ritual made only of reading once all of it was read", async () => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    const show = (id: string) => ({
      id,
      label: id,
      kind: "checkbox" as const,
      type: "show" as const,
      source: "today.glance" as const,
    });
    await save("morning", {
      ...mutation(0),
      title: "Morning check-in",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [show("one"), show("two")],
    });
    let current = (await service.current(context())).current!;
    for (const [stepId, status] of [
      ["two", "pending"],
      ["one", "completed"],
    ] as const) {
      current = (
        await service.saveResponse(
          current.id,
          stepId,
          { ...mutation(current.revision), value: true, submitted: true },
          context(),
        )
      ).current!;
      expect(current.status).toBe(status);
    }
  });
  it("ends early as done once one step is done, in any order", async () => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    await save("morning", {
      ...mutation(0),
      title: "Morning check-in",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: ["one", "two", "three"].map((id) => ({ id, label: id, kind: "checkbox" as const })),
    });
    let { current } = await service.current(context());
    ({ current } = await service.saveResponse(
      current!.id,
      "three",
      { ...mutation(current!.revision), value: true, submitted: true },
      context(),
    ));
    const result = await service.act(
      current!.id,
      { ...mutation(current!.revision), kind: "complete" },
      context(),
    );
    expect(result).toMatchObject({
      outcome: "applied",
      state: { current: { status: "completed" }, streakCount: 1 },
    });
  });
  it("rejects incompatible settings and invalid responses without changing the snapshot", async () => {
    await clear();
    clock = new Date("2026-10-07T12:00:00Z");
    const input = {
      ...mutation(0),
      title: "Validate",
      enabled: true,
      time: "06:00",
      timeZone: "America/New_York",
      steps: [
        { id: "check", label: "Check", kind: "checkbox" as const },
        { id: "text", label: "Text", kind: "short_text" as const },
        { id: "time", label: "Wake up", kind: "time" as const },
        { id: "date", label: "Date", kind: "date" as const },
        { id: "number", label: "Minutes", kind: "number" as const },
        { id: "mood", label: "Mood", kind: "multiple_choice" as const, options: ["Good", "Okay"] },
      ],
    };
    const definition = await save("morning", input);
    expect(await save("morning", input)).toEqual(definition);
    await expect(save("morning", { ...input, title: "Changed payload" })).rejects.toThrow();
    await expect(save("morning", { ...input, requestId: crypto.randomUUID() })).rejects.toThrow(
      /changed/,
    );
    await expect(save("evening", { ...input, requestId: crypto.randomUUID() })).rejects.toThrow(
      /Another ritual is due at this time/,
    );
    const current = (await service.current(context())).current!;
    for (const [stepId, value, submitted] of [
      ["absent", true, true],
      ["check", "bad", true],
      ["text", true, true],
      ["text", "  ", true],
      ["time", "25:00", true],
      ["date", "2026-02-30", true],
      ["number", "Infinity", true],
      ["mood", "Not an option", true],
    ] as const) {
      await expect(
        service.saveResponse(
          current.id,
          stepId,
          { ...mutation(current.revision), value, submitted },
          context(),
        ),
      ).rejects.toThrow();
    }
    expect((await service.current(context())).current?.responses).toEqual([]);
    const incomplete = await service.act(
      current.id,
      { ...mutation(current.revision), kind: "complete" },
      context(),
    );
    expect(incomplete).toMatchObject({
      outcome: "conflict",
      state: { current: { status: "pending" } },
    });
    let answered = incomplete.state;
    // Every answer but the last keeps the ritual open.
    for (const [stepId, value] of [
      ["check", true],
      ["text", "Reflection"],
      ["time", "06:30"],
      ["date", "2026-10-07"],
      ["number", "15.5"],
    ] as const) {
      answered = await service.saveResponse(
        current.id,
        stepId,
        { ...mutation(answered.current!.revision), value, submitted: true },
        context(),
      );
      expect(answered.current?.status).toBe("pending");
    }
    expect(answered.current?.responses).toHaveLength(5);
    expect((await service.export(context())).definitions).toHaveLength(1);
    await save("morning", { ...input, ...mutation(definition.revision), enabled: false });
    expect((await service.history(context(), { limit: 1 })).items[0]?.status).toBe(
      "cancelled_configuration",
    );
    await save("morning", { ...input, ...mutation(definition.revision + 1), enabled: true });
    expect((await service.list(context()))[0]?.enabledAt).toBe(clock.toISOString());
  });
  it("settles expired occurrences when history or export is the only reader", async () => {
    for (const read of [
      () => service.history(context(), { limit: 50 }).then((r) => r.items),
      () => service.export(context()).then((r) => r.occurrences),
    ]) {
      clock = new Date(clock.getTime() + 86400000);
      const current = (await service.current(context())).current!;
      expect(current.status).toBe("pending");
      clock = new Date(Date.parse(current.expiresAt) + 1);
      const rows = await read();
      expect(rows.find((r) => r.id === current.id)?.status).toBe("missed");
    }
  });
  it("paginates equal-time occurrences without losing the tie", async () => {
    const [row] = await database.db
      .select()
      .from(ritualOccurrences)
      .where(eq(ritualOccurrences.userId, userId));
    const id = crypto.randomUUID();
    await database.db.insert(ritualOccurrences).values({
      ...row!,
      id,
      localDate: "2025-01-01",
      data: { ...row!.data, id, scheduledLocalDate: "2025-01-01", status: "completed" },
    });
    const expected = (await service.history(context(), { limit: 50 })).items.map((o) => o.id);
    const actual: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.history(context(), { limit: 1, ...(cursor ? { cursor } : {}) });
      actual.push(...page.items.map((o) => o.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(actual).toEqual(expected);
    expect(actual).toContain(id);
  });
  it("stores bounded retry receipts without duplicating private answers", async () => {
    const rows = await database.db
      .select()
      .from(ritualRequests)
      .where(eq(ritualRequests.userId, userId));
    const receipts = rows.map((r) => r.result).filter((r) => r !== null);
    expect(receipts.length).toBeGreaterThan(0);
    for (const receipt of receipts) {
      expect(receipt).toMatchObject({ receiptVersion: 1 });
      expect(JSON.stringify(receipt).length).toBeLessThan(400);
      expect(receipt).not.toHaveProperty("state");
      expect(receipt).not.toHaveProperty("responses");
    }
  });
  it("replays definition receipts from immutable versions and answer receipts with fresh state", async () => {
    const definition = (await service.list(context()))[0]!;
    const input = {
      ...definition,
      ...mutation(definition.revision),
      title: "Original receipt title",
      steps: [
        { id: "receipt", label: "Receipt", kind: "checkbox" as const },
        { id: "extra", label: "Extra", kind: "checkbox" as const, optional: true },
      ],
    };
    const saved = await save("morning", input);
    await save("morning", { ...saved, ...mutation(saved.revision), title: "Latest title" });
    expect(await save("morning", input)).toEqual(saved);
    expect((await service.list(context())).find((d) => d.id === definition.id)?.title).toBe(
      "Latest title",
    );
    clock = new Date(clock.getTime() + 86400000);
    const current = (await service.current(context())).current!;
    const answer = { ...mutation(current.revision), value: true, submitted: true };
    const answered = await service.saveResponse(current.id, "receipt", answer, context());
    expect(answered.current?.status).toBe("pending");
    const corrected = await service.saveResponse(
      current.id,
      "receipt",
      { ...mutation(answered.current!.revision), value: false, submitted: false },
      context(),
    );
    const replay = await service.saveResponse(current.id, "receipt", answer, context());
    expect(replay.current).toEqual(corrected.current);
    expect(replay.current?.responses).toHaveLength(1);
    expect(replay.current?.responses.at(-1)?.value).toBe(false);
  });
  it.each(["11:00", "12:00", "23:00"])(
    "rescheduling evening to %s only affects future boundaries",
    async (time) => {
      await clear();
      clock = new Date("2026-11-10T17:00:00Z"); // noon New York
      for (const template of ["morning", "evening"] as const) {
        await save(template, {
          ...mutation(0),
          title: template,
          time: template === "morning" ? "06:00" : "21:00",
          timeZone: "America/New_York",
          enabled: true,
          steps: [{ id: "one", label: "Original step", kind: "checkbox" }],
        });
      }
      let state = await service.current(context());
      const original = state.current!;
      const evening = state.definitions.find((definition) => definition.template === "evening")!;
      await save("evening", {
        ...evening,
        ...mutation(evening.revision),
        time,
        steps: [{ id: "changed", label: "Changed future step", kind: "checkbox" }],
      });
      state = await service.current(context());
      expect(state.current?.id).toBe(original.id);
      expect(state.current?.status).toBe("pending");
      expect(state.current?.definition).toEqual(original.definition);
      const next = time !== "23:00" ? "2026-11-11T11:00:00.000Z" : "2026-11-11T04:00:00.000Z";
      expect(state.current?.expiresAt).toBe(next);
      expect(state.upcoming?.every((window) => window.dueAt > clock.toISOString())).toBe(true);
      clock = new Date("2026-11-11T03:00:00Z"); // past the original evening boundary
      expect((await service.current(context())).current?.id).toBe(original.id);
      clock = new Date(next);
      const after = (await service.current(context())).current!;
      expect(after.id).not.toBe(original.id);
      expect(after.definition.template).toBe(time !== "23:00" ? "morning" : "evening");
      const history = await service.history(context(), { limit: 100 });
      expect(
        history.items.filter(
          (entry) =>
            entry.definition.template === "evening" && entry.scheduledLocalDate === "2026-11-10",
        ),
      ).toHaveLength(time !== "23:00" ? 0 : 1);
    },
  );
  it("keeps repeated long autosaves bounded while exporting every correction", async () => {
    await clear();
    clock = new Date("2026-11-12T17:00:00Z");
    await save("morning", {
      ...mutation(0),
      title: "Morning",
      time: "06:00",
      timeZone: "America/New_York",
      enabled: true,
      steps: [
        { id: "journal", label: "Journal", kind: "short_text" },
        // An unanswered optional step keeps the ritual open across submitted autosaves.
        { id: "extra", label: "Extra", kind: "checkbox", optional: true },
      ],
    });
    let state = await service.current(context());
    const values: string[] = [];
    for (let index = 0; index < 160; index++) {
      const value = `${index}:`.padEnd(5000, "x");
      values.push(value);
      state = await service.saveResponse(
        state.current!.id,
        "journal",
        { ...mutation(state.current!.revision), value, submitted: true },
        context(),
      );
      expect(state.current?.responses).toHaveLength(1);
    }
    expect(JSON.stringify(state).length).toBeLessThan(50000);
    expect(state.current?.responses[0]?.value).toBe(values.at(-1));
    const history = await service.history(context(), { limit: 10 });
    expect(history.items[0]?.responses).toHaveLength(1);
    const exported = await service.export(context());
    const answers = exported.occurrences.find((entry) => entry.id === state.current?.id)!.responses;
    expect(answers).toHaveLength(160);
    expect(new Set(answers.map((response) => response.value))).toEqual(new Set(values));
    expect(answers.at(-1)?.value).toBe(values.at(-1));
    // A cache created before compaction is normalized on the next account read.
    await database.db
      .update(ritualOccurrences)
      .set({ data: { ...state.current!, responses: answers } })
      .where(eq(ritualOccurrences.id, state.current!.id));
    expect((await service.current(context())).current?.responses).toHaveLength(1);
    const [stored] = await database.db
      .select()
      .from(ritualOccurrences)
      .where(eq(ritualOccurrences.id, state.current!.id));
    expect(stored?.data.responses).toHaveLength(1);
    expect(
      (await service.export(context())).occurrences.find((entry) => entry.id === state.current?.id)
        ?.responses,
    ).toHaveLength(160);
  }, 20000);
  it.each(["disable", "delete"])(
    "does not resurrect yesterday's evening after %s of today's morning",
    async (operation) => {
      await clear();
      clock = new Date("2026-11-14T17:00:00Z");
      for (const template of ["morning", "evening"] as const) {
        await save(template, {
          ...mutation(0),
          title: template,
          enabled: true,
          time: template === "morning" ? "06:00" : "21:00",
          timeZone: "America/New_York",
          steps: [{ id: "one", label: "One", kind: "checkbox" }],
        });
      }
      const morning = (await service.list(context())).find(
        (definition) => definition.template === "morning",
      )!;
      expect((await service.current(context())).current?.definition.template).toBe("morning");
      if (operation === "disable") {
        await save("morning", { ...morning, ...mutation(morning.revision), enabled: false });
      } else await service.deleteData(morning.id, context());
      expect((await service.current(context())).current).toBeNull();
      expect(
        (await service.history(context(), { limit: 100 })).items.some(
          (entry) => entry.definition.template === "evening",
        ),
      ).toBe(false);
      clock = new Date("2026-11-15T02:00:00Z");
      const evening = (await service.current(context())).current!;
      expect(evening.definition.template).toBe("evening");
      expect(evening.scheduledLocalDate).toBe("2026-11-14");
      expect(evening.status).toBe("pending");
    },
  );
  it.each([
    { template: "morning" as const, instant: "2026-11-10T10:00:00Z", time: "06:00", due: false },
    { template: "evening" as const, instant: "2026-11-10T17:00:00Z", time: "21:00", due: false },
    { template: "morning" as const, instant: "2026-11-10T17:00:00Z", time: "06:00", due: true },
  ])(
    "initial $template enablement at $instant never backfills yesterday",
    async ({ template, instant, time, due }) => {
      await clear();
      clock = new Date(instant);
      await save(template, {
        ...mutation(0),
        title: template,
        enabled: true,
        time,
        timeZone: "America/New_York",
        steps: [{ id: "one", label: "One", kind: "checkbox" }],
      });
      const state = await service.current(context());
      if (due) expect(state.current?.scheduledLocalDate).toBe("2026-11-10");
      else expect(state.current).toBeNull();
      expect(
        (await service.history(context(), { limit: 100 })).items.every(
          (occurrence) => occurrence.scheduledLocalDate >= "2026-11-10",
        ),
      ).toBe(true);
    },
  );
  it("changes both enabled ritual zones atomically while preserving the open occurrence", async () => {
    await clear();
    clock = new Date("2026-11-05T12:00:00Z");
    for (const template of ["morning", "evening"] as const) {
      await save(template, {
        ...mutation(0),
        title: template,
        enabled: true,
        time: template === "morning" ? "06:00" : "21:00",
        timeZone: "America/New_York",
        steps: [{ id: "check", label: "Check", kind: "checkbox" }],
      });
    }
    const open = (await service.current(context())).current!;
    const definitions = await service.list(context());
    const morning = definitions.find((d) => d.template === "morning")!;
    const evening = definitions.find((d) => d.template === "evening")!;
    await database.db
      .update(users)
      .set({ planningTimezone: "Europe/London" })
      .where(eq(users.id, userId));
    const zoneContext = context();
    const updated = await service.list(zoneContext);
    const zoneAudit = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, zoneContext.requestId));
    expect(
      zoneAudit.filter((event) => event.action === "ritual.definition_zone_changed"),
    ).toHaveLength(2);
    expect(
      zoneAudit.find((event) => event.action === "ritual.occurrence_expiry_changed"),
    ).toMatchObject({
      actorId: userId,
      userId,
      entityId: open.id,
      before: { expiresAt: open.expiresAt },
      after: { expiresAt: "2026-11-05T21:00:00.000Z", source: "profile" },
    });
    const auditedCount = zoneAudit.length;
    await service.list(zoneContext);
    expect(
      await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.requestId, zoneContext.requestId)),
    ).toHaveLength(auditedCount);
    expect(updated.map((d) => d.timeZone)).toEqual(["Europe/London", "Europe/London"]);
    expect(updated.find((d) => d.template === "evening")?.revision).toBe(evening.revision + 1);
    expect(updated.find((d) => d.template === "morning")?.revision).toBe(morning.revision + 1);
    const preserved = (await service.current(context())).current!;
    expect(preserved.id).toBe(open.id);
    expect(preserved.timeZone).toBe("America/New_York");
    expect(preserved.definition.timeZone).toBe("America/New_York");
    expect(preserved.expiresAt).toBe("2026-11-05T21:00:00.000Z");
    expect(await service.list(context())).toEqual(updated);
    await expect(
      save("morning", {
        ...updated.find((d) => d.template === "morning")!,
        ...mutation(morning.revision + 1),
        timeZone: "America/New_York",
      }),
    ).rejects.toThrow(/profile time zone/);
    clock = new Date("2026-11-05T21:00:00Z");
    expect((await service.current(context())).current?.timeZone).toBe("Europe/London");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
  });
  it.each([true, false])(
    "inherits Reminder default %s and creates opted-in optional reminders only once",
    async (activeReminder) => {
      const ctx = await account(`optional-${activeReminder}@example.com`);
      await database.db.insert(activeReminderPreferences).values({
        userId: ctx.principal.userId,
        defaultActiveReminder: false,
        defaultTaskActiveReminder: !activeReminder,
        defaultReminderActiveReminder: activeReminder,
        revision: 1,
      });
      clock = new Date("2026-10-16T12:00:00Z"); // Friday, 08:00 New York
      await save(
        "morning",
        {
          ...mutation(0),
          title: "Morning",
          enabled: true,
          time: "06:00",
          timeZone: "America/New_York",
          reminderTime: "13:00",
          steps: [
            { id: "required", label: "Required", kind: "checkbox" },
            {
              id: "optional",
              label: "Optional journal",
              kind: "short_text",
              optional: true,
              days: [1, 2, 3, 4, 5],
            },
            { id: "weekend", label: "Weekend", kind: "checkbox", days: [0, 6] },
            { id: "done", label: "Done optional", kind: "checkbox", optional: true },
          ],
        },
        ctx,
      );
      let state = await service.current(ctx);
      expect(state.current!.definition.steps.map((s) => s.id)).toEqual([
        "required",
        "optional",
        "done",
      ]);
      expect(state.upcoming![0]!.definition.steps.map((s) => s.id)).toEqual([
        "required",
        "weekend",
        "done",
      ]);
      const id = state.current!.id;
      expect(
        (await service.act(id, { ...mutation(state.current!.revision), kind: "complete" }, ctx))
          .outcome,
      ).toBe("conflict");
      state = await service.current(ctx);
      for (const step of ["required", "done"]) {
        state = await service.saveResponse(
          id,
          step,
          { ...mutation(state.current!.revision), value: true, submitted: true },
          ctx,
        );
        // The unanswered optional journal keeps the ritual open for an explicit completion.
        expect(state.current?.status).toBe("pending");
      }
      const action = {
        ...mutation(state.current!.revision),
        kind: "complete" as const,
        optionalReminderAt: "2026-10-16T17:00:00Z",
      };
      const remindersBefore = await database.db.select().from(reminders);
      await expect(
        service.act(id, { ...action, requestId: crypto.randomUUID() }, context()),
      ).rejects.toThrow(/not found/i);
      expect(await database.db.select().from(reminders)).toEqual(remindersBefore);
      expect((await service.current(ctx)).current?.status).toBe("pending");
      const result = await service.act(id, action, ctx);
      expect(result.outcome).toBe("applied");
      expect(result.state.current!.optionalFollowUp).toMatchObject({
        stepIds: ["optional"],
        dueAt: "2026-10-16T17:00:00.000Z",
      });
      // Replays retain the accepted follow-up even after its creation default changes.
      await database.db
        .update(activeReminderPreferences)
        .set({ defaultReminderActiveReminder: !activeReminder, revision: 2 })
        .where(eq(activeReminderPreferences.userId, ctx.principal.userId));
      expect(await service.act(id, action, ctx)).toEqual(result);
      const rows = await database.db
        .select()
        .from(reminders)
        .where(eq(reminders.userId, ctx.principal.userId));
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        title: "Optional journal",
        activeReminder,
        timezone: "America/New_York",
        dueAt: new Date(action.optionalReminderAt),
        notes: "Morning · 2026-10-16",
      });
      clock = new Date("2026-10-17T12:00:00Z");
      state = await service.current(ctx);
      for (const step of ["required", "weekend"])
        state = await service.saveResponse(
          state.current!.id,
          step,
          { ...mutation(state.current!.revision), value: true, submitted: true },
          ctx,
        );
      const skippedOptional = await service.act(
        state.current!.id,
        { ...mutation(state.current!.revision), kind: "complete" },
        ctx,
      );
      expect(skippedOptional.outcome).toBe("applied");
      expect(skippedOptional.state.current!.optionalFollowUp).toBeUndefined();
      expect(
        await database.db
          .select()
          .from(reminders)
          .where(eq(reminders.userId, ctx.principal.userId)),
      ).toHaveLength(1);
    },
  );
  it("keeps invalid reminder completion atomic, recovers a late sync, and settles empty days", async () => {
    const ctx = await account("later@example.com");
    clock = new Date("2026-10-16T12:00:00Z");
    const definition = await save(
      "morning",
      {
        ...mutation(0),
        title: "Morning",
        enabled: true,
        time: "06:00",
        timeZone: "America/New_York",
        steps: [{ id: "journal", label: "Journal", kind: "short_text", optional: true, days: [5] }],
      },
      ctx,
    );
    const current = (await service.current(ctx)).current!;
    for (const optionalReminderAt of ["bad", "2026-10-16T11:00:00Z", "2026-10-18T12:00:00Z"]) {
      await expect(
        service.act(
          current.id,
          { ...mutation(current.revision), kind: "complete", optionalReminderAt },
          ctx,
        ),
      ).rejects.toThrow("Choose a reminder time");
      expect((await service.current(ctx)).current!.status).toBe("pending");
      expect(
        await database.db
          .select()
          .from(reminders)
          .where(eq(reminders.userId, ctx.principal.userId)),
      ).toHaveLength(0);
    }
    // Changes apply to future occurrences, preserving today's original step schedule.
    await save(
      "morning",
      {
        ...definition,
        ...mutation(definition.revision),
        steps: [{ ...definition.steps[0]!, days: [6] }],
      },
      ctx,
    );
    expect((await service.current(ctx)).current!.definition.steps[0]!.days).toEqual([5]);
    const input = {
      ...mutation(current.revision),
      kind: "complete" as const,
      optionalReminderAt: "2026-10-16T13:00:00Z",
    };
    clock = new Date("2026-10-16T14:00:00Z");
    const completed = await service.act(current.id, input, ctx);
    expect(completed.state.current!.optionalFollowUp!.dueAt).toBe("2026-10-16T14:01:00.000Z");
    clock = new Date("2026-10-18T12:00:00Z");
    const empty = (await service.current(ctx)).current!;
    expect(empty.definition.steps).toEqual([]);
    expect(empty.status).toBe("completed");
    expect(empty.settledAt).toBe(empty.dueAt);
  });
  it("counts separate streaks from retained history and applied skips", async () => {
    const ctx = await account("streak@example.com", "UTC");
    clock = new Date("2026-11-01T05:00:00Z");
    await save(
      "morning",
      {
        ...mutation(0),
        title: "Morning",
        enabled: true,
        time: "06:00",
        timeZone: "UTC",
        steps: [{ id: "optional", label: "Optional", kind: "checkbox", optional: true }],
      },
      ctx,
    );
    for (let day = 1; day <= 10; day++) {
      clock = new Date(`2026-11-${String(day).padStart(2, "0")}T12:00:00Z`);
      const state = await service.current(ctx);
      expect(state.streakCount).toBe(day - 1);
      const completed = await service.act(
        state.current!.id,
        { ...mutation(state.current!.revision), kind: "complete" },
        ctx,
      );
      expect(completed.state.streakCount).toBe(day);
    }
    clock = new Date("2026-11-11T12:00:00Z");
    let state = await service.current(ctx);
    expect(state.streakCount).toBe(10);
    const skipped = await service.act(
      state.current!.id,
      { ...mutation(state.current!.revision), kind: "skip" },
      ctx,
    );
    expect(skipped.state.streakCount).toBe(0);
    clock = new Date("2026-11-12T12:00:00Z");
    state = await service.current(ctx);
    expect(state.streakCount).toBe(0);
    clock = new Date("2026-11-15T12:00:00Z");
    await save(
      "evening",
      {
        ...mutation(0),
        title: "Evening",
        enabled: true,
        time: "18:00",
        timeZone: "UTC",
        steps: [{ id: "rest", label: "Rest", kind: "checkbox", optional: true }],
      },
      ctx,
    );
    clock = new Date("2026-11-15T19:00:00Z");
    state = await service.current(ctx);
    expect(state.current!.definition.template).toBe("evening");
    expect(state.streakCount).toBe(0);
    const evening = await service.act(
      state.current!.id,
      { ...mutation(state.current!.revision), kind: "complete" },
      ctx,
    );
    expect(evening.state.streakCount).toBe(1);
    clock = new Date("2026-11-16T12:00:00Z");
    state = await service.current(ctx);
    expect(state.current!.definition.template).toBe("morning");
    expect(state.streakCount).toBe(0);
  });
  it("completes by itself only when every step, optional ones included, is answered", async () => {
    const ctx = await account("auto-complete@example.com", "UTC");
    clock = new Date("2026-11-20T12:00:00Z");
    await save(
      "morning",
      {
        ...mutation(0),
        title: "Morning",
        enabled: true,
        time: "06:00",
        timeZone: "UTC",
        steps: [
          { id: "water", label: "Water", kind: "checkbox" },
          { id: "focus", label: "Focus", kind: "short_text" },
          { id: "stretch", label: "Stretch", kind: "checkbox", optional: true },
        ],
      },
      ctx,
    );
    let state = await service.current(ctx);
    const id = state.current!.id;
    for (const [stepId, value] of [
      ["water", true],
      ["focus", "Ship the release"],
    ] as const) {
      state = await service.saveResponse(
        id,
        stepId,
        { ...mutation(state.current!.revision), value, submitted: true },
        ctx,
      );
      expect(state.current?.status).toBe("pending");
    }
    // A draft of the last step does not finish the ritual.
    state = await service.saveResponse(
      id,
      "stretch",
      { ...mutation(state.current!.revision), value: false, submitted: false },
      ctx,
    );
    expect(state.current?.status).toBe("pending");
    const last = { ...mutation(state.current!.revision), value: true, submitted: true };
    state = await service.saveResponse(id, "stretch", last, ctx);
    expect(state.current).toMatchObject({ status: "completed", settledAt: clock.toISOString() });
    expect(state.current?.actions.map((action) => action.kind)).toEqual(["complete_applied"]);
    expect(state.current?.actions[0]).toMatchObject({
      requestId: last.requestId,
      outcome: "applied",
    });
    expect(state.streakCount).toBe(1);
    // The finishing answer replays as the same completed state without a second action.
    const replay = await service.saveResponse(id, "stretch", last, ctx);
    expect(replay.current).toEqual(state.current);
    const explicit = await service.act(
      id,
      { ...mutation(state.current!.revision), kind: "complete" },
      ctx,
    );
    expect(explicit.outcome).toBe("conflict");
    expect(explicit.state.current?.actions.map((action) => action.kind)).toEqual([
      "complete_applied",
    ]);
    await expect(
      service.saveResponse(
        id,
        "focus",
        { ...mutation(state.current!.revision), value: "Changed", submitted: true },
        ctx,
      ),
    ).rejects.toThrow(/changed/);
    const audit = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, ctx.principal.userId));
    expect(audit.filter((event) => event.action === "ritual.completed_by_answers")).toHaveLength(1);
    expect(audit.filter((event) => event.action === "ritual.response_saved")).toHaveLength(3);

    // Leaving the optional step keeps the explicit completion and its follow-up reminder.
    clock = new Date("2026-11-21T12:00:00Z");
    state = await service.current(ctx);
    const next = state.current!.id;
    for (const [stepId, value] of [
      ["water", true],
      ["focus", "Rest"],
    ] as const)
      state = await service.saveResponse(
        next,
        stepId,
        { ...mutation(state.current!.revision), value, submitted: true },
        ctx,
      );
    expect(state.current?.status).toBe("pending");
    const completed = await service.act(
      next,
      {
        ...mutation(state.current!.revision),
        kind: "complete",
        optionalReminderAt: "2026-11-21T15:00:00Z",
      },
      ctx,
    );
    expect(completed.outcome).toBe("applied");
    expect(completed.state.current).toMatchObject({
      status: "completed",
      optionalFollowUp: { stepIds: ["stretch"], dueAt: "2026-11-21T15:00:00.000Z" },
    });
    expect(completed.state.streakCount).toBe(2);
    expect(
      await database.db.select().from(reminders).where(eq(reminders.userId, ctx.principal.userId)),
    ).toEqual([expect.objectContaining({ title: "Stretch", notes: "Morning · 2026-11-21" })]);
  });
  it("undoes a recent skip while its window is open and recomputes the streak", async () => {
    const ctx = await account("undo-skip@example.com", "UTC");
    clock = new Date("2026-11-20T12:00:00Z");
    await save(
      "morning",
      {
        ...mutation(0),
        title: "Morning",
        enabled: true,
        time: "06:00",
        timeZone: "UTC",
        steps: [{ id: "water", label: "Water", kind: "checkbox" }],
      },
      ctx,
    );
    let state = await service.current(ctx);
    state = await service.saveResponse(
      state.current!.id,
      "water",
      { ...mutation(state.current!.revision), value: true, submitted: true },
      ctx,
    );
    expect(state.current?.status).toBe("completed");
    expect(state.streakCount).toBe(1);

    clock = new Date("2026-11-21T12:00:00Z");
    state = await service.current(ctx);
    expect(state.streakCount).toBe(1);
    const id = state.current!.id;
    const skipped = await service.act(
      id,
      { ...mutation(state.current!.revision), kind: "skip" },
      ctx,
    );
    expect(skipped.outcome).toBe("applied");
    expect(skipped.state.current?.status).toBe("skipped");
    expect(skipped.state.streakCount).toBe(0);
    // Undo needs the skipped revision, like every other action.
    const stale = await service.act(
      id,
      { ...mutation(state.current!.revision), kind: "undo_skip" },
      ctx,
    );
    expect(stale.outcome).toBe("conflict");
    clock = new Date(clock.getTime() + 5000);
    const undo = { ...mutation(stale.state.current!.revision), kind: "undo_skip" as const };
    const undone = await service.act(id, undo, ctx);
    expect(undone.outcome).toBe("applied");
    expect(undone.state.current).toMatchObject({ id, status: "pending", settledAt: null });
    expect(undone.state.current?.actions.map((action) => action.kind)).toEqual([
      "skip_pressed",
      "skip_applied",
      "skip_undone",
    ]);
    expect(undone.state.streakCount).toBe(1);
    expect(await service.act(id, undo, ctx)).toMatchObject({ outcome: "applied" });
    // Undo applies only to a skip; a pending ritual has nothing to reopen.
    const pending = await service.act(
      id,
      { ...mutation(undone.state.current!.revision), kind: "undo_skip" },
      ctx,
    );
    expect(pending.outcome).toBe("conflict");
    const answered = await service.saveResponse(
      id,
      "water",
      { ...mutation(pending.state.current!.revision), value: true, submitted: true },
      ctx,
    );
    expect(answered.current?.status).toBe("completed");
    expect(answered.streakCount).toBe(2);
    const audit = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, ctx.principal.userId));
    expect(audit.some((event) => event.action === "ritual.undo_skip")).toBe(true);

    // A minute after the skip, it stays skipped.
    clock = new Date("2026-11-22T12:00:00Z");
    state = await service.current(ctx);
    const late = await service.act(
      state.current!.id,
      { ...mutation(state.current!.revision), kind: "skip" },
      ctx,
    );
    clock = new Date(clock.getTime() + 61_000);
    const tooLate = await service.act(
      state.current!.id,
      { ...mutation(late.state.current!.revision), kind: "undo_skip" },
      ctx,
    );
    expect(tooLate.outcome).toBe("conflict");
    expect((await service.current(ctx)).current?.status).toBe("skipped");

    // A skip moments before the window closes cannot reopen it afterward.
    clock = new Date("2026-11-24T05:59:55Z");
    state = await service.current(ctx);
    expect(state.current?.scheduledLocalDate).toBe("2026-11-23");
    const closing = await service.act(
      state.current!.id,
      { ...mutation(state.current!.revision), kind: "skip" },
      ctx,
    );
    expect(closing.outcome).toBe("applied");
    clock = new Date(Date.parse(state.current!.expiresAt) + 1000);
    const closed = await service.act(
      state.current!.id,
      { ...mutation(closing.state.current!.revision), kind: "undo_skip" },
      ctx,
    );
    expect(closed.outcome).toBe("conflict");
    const history = await service.history(ctx, { limit: 10, dateFrom: "2026-11-23" });
    expect(history.items.find((item) => item.id === state.current!.id)?.status).toBe("skipped");
  });
  it("keeps a custom workspace ritual beside morning and evening and enforces identity rules", async () => {
    const ctx = await account("custom@example.com");
    clock = new Date("2026-11-20T10:00:00Z"); // 05:00 New York, before any ritual is due
    const base = {
      enabled: true,
      timeZone: "America/New_York",
      steps: [{ id: "one", label: "One", kind: "checkbox" as const }],
    };
    const morning = await save(
      "morning",
      { ...mutation(0), ...base, title: "Morning", time: "06:00" },
      ctx,
    );
    await save("evening", { ...mutation(0), ...base, title: "Evening", time: "21:00" }, ctx);
    const customId = crypto.randomUUID();
    const custom = await service.saveDefinition(
      customId,
      {
        ...mutation(0),
        ...base,
        owner: "finances",
        template: null,
        title: "Money check",
        time: "12:00",
        windowEnds: "end_of_day",
        steps: [{ id: "balance", label: "Check balances", kind: "checkbox" }],
      },
      ctx,
    );
    expect(custom).toMatchObject({
      id: customId,
      revision: 1,
      owner: "finances",
      template: null,
      trigger: "schedule",
      eventKind: null,
      windowEnds: "end_of_day",
      notify: true,
      liveActivity: false,
    });
    const definitions = await service.list(ctx);
    expect(definitions.map((d) => d.template).sort()).toEqual(["evening", "morning", null].sort());
    clock = new Date("2026-11-20T17:30:00Z"); // 12:30 New York
    let state = await service.current(ctx);
    expect(state.current).toMatchObject({ ritualId: customId, scheduledLocalDate: "2026-11-20" });
    expect(state.current?.expiresAt).toBe("2026-11-21T02:00:00.000Z"); // 21:00, before midnight
    const finances = await service.history(ctx, { limit: 10, ritualId: customId });
    expect(finances.items.map((item) => item.definition.owner)).toEqual(["finances"]);
    // A second custom ritual is allowed; templates stay unique.
    const second = await service.saveDefinition(
      crypto.randomUUID(),
      {
        ...mutation(0),
        ...base,
        owner: "tasks",
        template: null,
        title: "Plan tasks",
        time: "15:00",
        notify: false,
        liveActivity: true,
      },
      ctx,
    );
    expect(second).toMatchObject({ owner: "tasks", notify: false, liveActivity: true });
    await expect(
      service.saveDefinition(
        crypto.randomUUID(),
        {
          ...mutation(0),
          ...base,
          owner: "today",
          template: "morning",
          title: "Another morning",
          time: "07:00",
        },
        ctx,
      ),
    ).rejects.toThrow(/You already have this ritual/);
    // Updating an existing template ritual keeps its identity.
    expect(
      (
        await save(
          "morning",
          { ...morning, ...mutation(morning.revision), title: "Rise", time: "07:00" },
          ctx,
        )
      ).id,
    ).toBe(morning.id);
    // Two enabled scheduled rituals cannot share a minute.
    await expect(
      service.saveDefinition(
        crypto.randomUUID(),
        {
          ...mutation(0),
          ...base,
          owner: "mail",
          template: null,
          title: "Inbox",
          time: "12:00",
        },
        ctx,
      ),
    ).rejects.toThrow(/Another ritual is due at this time/);
    await expect(
      service.saveDefinition(
        customId,
        { ...custom, ...mutation(custom.revision), time: "21:00" },
        ctx,
      ),
    ).rejects.toThrow(/Another ritual is due at this time/);
    // A disabled ritual, or one started by an event, does not claim the minute.
    const disabled = await service.saveDefinition(
      crypto.randomUUID(),
      {
        ...mutation(0),
        ...base,
        enabled: false,
        owner: "mail",
        template: null,
        title: "Inbox",
        time: "12:00",
      },
      ctx,
    );
    expect(disabled.enabled).toBe(false);
    const payday = await service.saveDefinition(
      crypto.randomUUID(),
      {
        ...mutation(0),
        ...base,
        owner: "finances",
        template: "payday",
        title: "Payday",
        trigger: "event",
        eventKind: "paycheck_received",
        time: "12:00",
      },
      ctx,
    );
    expect(payday).toMatchObject({
      trigger: "event",
      eventKind: "paycheck_received",
      liveActivity: true,
    });
    state = await service.current(ctx);
    expect(state.current?.ritualId).toBe(customId);
    expect(state.upcoming?.some((window) => window.ritualId === payday.id)).toBe(false);
    expect(await service.list(ctx)).toHaveLength(6);
  });
  it("limits how many rituals are on at once", async () => {
    const ctx = await account("limit@example.com", "UTC");
    clock = new Date("2026-11-20T12:00:00Z");
    for (let index = 0; index < 10; index++)
      await service.saveDefinition(
        crypto.randomUUID(),
        {
          ...mutation(0),
          owner: "today",
          template: null,
          title: `Ritual ${index}`,
          enabled: true,
          time: `${String(index + 8).padStart(2, "0")}:00`,
          timeZone: "UTC",
          steps: [{ id: "one", label: "One", kind: "checkbox" }],
        },
        ctx,
      );
    const eleventh = {
      ...mutation(0),
      owner: "today" as const,
      template: null,
      title: "Ritual 10",
      enabled: true,
      time: "20:00",
      timeZone: "UTC",
      steps: [{ id: "one", label: "One", kind: "checkbox" as const }],
    };
    await expect(service.saveDefinition(crypto.randomUUID(), eleventh, ctx)).rejects.toThrow(
      /Up to 10 rituals/,
    );
    expect(
      (await service.saveDefinition(crypto.randomUUID(), { ...eleventh, enabled: false }, ctx))
        .enabled,
    ).toBe(false);
  });
});
