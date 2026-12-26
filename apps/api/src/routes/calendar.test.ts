import type { AccessScope, CalendarReview, CalendarStatus } from "@personal-os/domain";
import { Hono } from "hono";
import type { createCalendarService } from "../calendar/service.js";
import type { createCalendarStewardshipService } from "../calendar/stewardship-service.js";
import type { createCalendarTodayService } from "../calendar/today-service.js";
import { AppError, errorResponse } from "../errors.js";
import type { AppEnv } from "../types.js";
import { registerCalendarRoutes } from "./calendar.js";

const id = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const now = "2026-07-28T15:00:00.000Z";
const candidate = {
  allDay: false,
  buffer: { afterMinutes: 15, beforeMinutes: 15 },
  calendarId: id,
  endsAt: "2026-08-01T17:00:00.000Z",
  evidence: {
    kind: "booking" as const,
    source: {
      accountId,
      provider: "google" as const,
      remoteId: "booking-1",
      revision: "v1",
      sourceType: "mail_thread" as const,
    },
    summary: "Confirmed reservation.",
  },
  flexibility: "hard" as const,
  location: null,
  notes: null,
  startsAt: "2026-08-01T16:00:00.000Z",
  timezone: "UTC",
  title: "Reservation",
  visibility: "private" as const,
};
const calendar = {
  accountId,
  color: null,
  id,
  isPrimary: true,
  isSelected: true,
  isWritable: true,
  lastSyncedAt: now,
  name: "Personal",
  provider: "local" as const,
  timezone: "UTC",
};
const proposal = {
  authority: "caller_supplied_unverified" as const,
  candidate,
  destination: calendar,
  possibleDuplicateEventId: null,
  fingerprint: "a".repeat(64),
  policy: {
    canApply: false,
    effectivePolicy: "preview" as const,
    reasons: [],
    requestedPolicy: "preview" as const,
    requiresInteractiveApproval: true,
  },
  providerEffect: "local_write" as const,
  warnings: [],
};
const review: CalendarReview = {
  createdAt: now,
  evidenceCutoff: now,
  findings: [],
  health: [],
  id,
  ledgerFingerprint: "a".repeat(64),
  nextMaintenanceAt: "2026-07-28T15:15:00.000Z",
  playbookVersion: "1.0.0",
  profileVersion: null,
  recommendations: [],
  rulebookVersion: "calendar-defaults-v1",
  scope: { type: "all_outstanding" },
  scopeEnd: "2026-11-25T15:00:00.000Z",
  scopeStart: "2026-06-28T15:00:00.000Z",
  sourceFreshness: [],
  state: "maintained",
};
const status: CalendarStatus = {
  asOf: now,
  authority: {
    approvedRule: [],
    automatic: ["inspect", "assess"],
    individualApproval: ["create_event", "move_event", "resize_event", "trash_event"],
    unavailable: ["rsvp", "invite", "cancel_attended_event", "book_travel", "send_correspondence"],
  },
  backlog: {
    actionable: 0,
    ambiguousEffects: null,
    awaitingApproval: null,
    awaitingInput: 0,
    blocked: 0,
    failed: null,
    openFindings: 0,
  },
  health: [],
  latestReview: review,
  lifecycle: "maintained",
  readiness: "ready",
  setupBlockers: [],
  sources: [],
  validNextOperations: ["assess_calendar"],
};

const unusedToday = { today: vi.fn() } as unknown as ReturnType<typeof createCalendarTodayService>;

describe("Calendar routes", () => {
  it("applies a complete selection only for the authenticated owner with read and write", async () => {
    const app = new Hono<AppEnv>();
    const scopes = new Set<AccessScope>(["calendar:read"]);
    let actorType: "agent" | "user" = "user";
    let actorId = id;
    const applyCalendarSelection = vi.fn(async () => [{ id, isSelected: true }]);
    app.use("*", async (context, next) => {
      context.set("principal", { actorId, actorType, userId: id, scopes });
      context.set("requestId", "select-set");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: { applyCalendarSelection } as unknown as ReturnType<typeof createCalendarService>,
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: c.get("requestId") }),
      stewardship: {} as ReturnType<typeof createCalendarStewardshipService>,
      today: unusedToday,
    });
    const input = { expected: [{ id, isSelected: false }], selectedIds: [id] };
    const apply = (body: unknown = input) =>
      app.request("/v1/calendars/selection", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await apply()).status).toBe(403);
    scopes.add("calendar:write");
    scopes.delete("calendar:read");
    expect((await apply()).status).toBe(403);
    scopes.add("calendar:read");
    actorType = "agent";
    expect((await apply()).status).toBe(403);
    actorType = "user";
    actorId = accountId;
    expect((await apply()).status).toBe(403);
    actorId = id;
    expect((await apply({ ...input, userId: accountId })).status).toBe(400);
    expect((await apply({ ...input, selectedIds: ["not-an-id"] })).status).toBe(400);
    expect(applyCalendarSelection).not.toHaveBeenCalled();
    const response = await apply();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ calendars: [{ id, isSelected: true }] });
    expect(applyCalendarSelection).toHaveBeenCalledWith(
      input,
      expect.objectContaining({ requestId: "select-set" }),
    );
  });

  it("serves today's answer to a Calendar reader with the caller's scopes", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>();
    const answer = { date: "2026-12-09" };
    const today = { today: vi.fn(async () => answer) };
    app.use("*", async (context, next) => {
      context.set("principal", { actorId: id, actorType: "agent", scopes, userId: id });
      context.set("requestId", "calendar-today-route-test");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: {} as ReturnType<typeof createCalendarService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      stewardship: {} as ReturnType<typeof createCalendarStewardshipService>,
      today: today as unknown as ReturnType<typeof createCalendarTodayService>,
    });
    expect((await app.request("/v1/calendars/today")).status).toBe(403);
    expect(today.today).not.toHaveBeenCalled();
    scopes = new Set<AccessScope>(["calendar:read"]);
    const response = await app.request("/v1/calendars/today");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ today: answer });
    expect(today.today).toHaveBeenCalledWith(id, scopes, "full");
    expect((await app.request("/v1/calendars/today?privacy=redacted")).status).toBe(200);
    expect(today.today).toHaveBeenLastCalledWith(id, scopes, "redacted");
    expect((await app.request("/v1/calendars/today?privacy=nothing")).status).toBe(400);
    expect(today.today).toHaveBeenCalledTimes(2);
  });

  it("lists the copies folded into a range's events for a Calendar reader", async () => {
    const app = new Hono<AppEnv>();
    const listEventCopies = vi.fn(async () => [{ eventId: id, copies: [] }]);
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "user",
        scopes: new Set<AccessScope>(["calendar:read"]),
        userId: id,
      });
      context.set("requestId", "event-copies");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: { listEventCopies } as unknown as ReturnType<typeof createCalendarService>,
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: c.get("requestId") }),
      stewardship: {} as ReturnType<typeof createCalendarStewardshipService>,
      today: unusedToday,
    });
    const response = await app.request(`/v1/events/copies?from=${now}&to=2026-07-29T15:00:00.000Z`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ copies: [{ eventId: id, copies: [] }] });
    expect(listEventCopies).toHaveBeenCalledWith(id, { from: now, to: "2026-07-29T15:00:00.000Z" });
    expect((await app.request("/v1/events/copies")).status).toBe(400);
  });

  it("keeps status and read-only review creation Calendar-read scoped", async () => {
    const app = new Hono<AppEnv>();
    let scopes = new Set<AccessScope>();
    const calendarService = {} as ReturnType<typeof createCalendarService>;
    const stewardship = {
      createReview: vi.fn(async () => review),
      getStatus: vi.fn(async () => status),
    };
    app.use("*", async (context, next) => {
      context.set("principal", { actorId: id, actorType: "agent", scopes, userId: id });
      context.set("requestId", "calendar-stewardship-route-test");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: calendarService,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      stewardship: stewardship as unknown as ReturnType<typeof createCalendarStewardshipService>,
      today: unusedToday,
    });
    const request = (path: string, init?: RequestInit) =>
      app.request(path, { headers: { "content-type": "application/json" }, ...init });

    expect((await request("/v1/calendars/status")).status).toBe(403);
    expect((await request("/v1/calendars/reviews", { body: "{}", method: "POST" })).status).toBe(
      403,
    );
    expect(stewardship.getStatus).not.toHaveBeenCalled();
    expect(stewardship.createReview).not.toHaveBeenCalled();

    scopes = new Set<AccessScope>(["calendar:read"]);
    const statusResponse = await request("/v1/calendars/status");
    expect(statusResponse.status).toBe(200);
    expect(await statusResponse.json()).toEqual({ status });
    const reviewResponse = await request("/v1/calendars/reviews", {
      body: "{}",
      method: "POST",
    });
    expect(reviewResponse.status).toBe(201);
    expect(await reviewResponse.json()).toEqual({ review });
    expect(stewardship.getStatus).toHaveBeenCalledWith(id);
    expect(stewardship.createReview).toHaveBeenCalledWith(id, {
      scope: { type: "all_outstanding" },
    });
  });

  it("maps a busy stewardship publication to an honest conflict response", async () => {
    const app = new Hono<AppEnv>();
    const stewardship = {
      createReview: vi.fn(async () => {
        throw new AppError(
          "conflict",
          "A Calendar review is already being published. Try again shortly.",
        );
      }),
      getStatus: vi.fn(async () => status),
    };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType: "agent",
        scopes: new Set<AccessScope>(["calendar:read"]),
        userId: id,
      });
      context.set("requestId", "calendar-busy-route-test");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: {} as ReturnType<typeof createCalendarService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      stewardship: stewardship as unknown as ReturnType<typeof createCalendarStewardshipService>,
      today: unusedToday,
    });

    const response = await app.request("/v1/calendars/reviews", {
      headers: { "content-type": "application/json" },
      method: "POST",
      body: "{}",
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: {
        code: "conflict",
        message: "A Calendar review is already being published. Try again shortly.",
      },
    });
  });

  it("keeps commitment intake preview-only and read-scoped", async () => {
    const app = new Hono<AppEnv>();
    let actorType: "agent" | "user" = "agent";
    let scopes = new Set<AccessScope>();
    const calendarService = {
      createEvent: vi.fn(async () => ({ id })),
      createEventBlock: vi.fn(async () => ({ id })),
      createLocalCalendar: vi.fn(async () => calendar),
      deleteEvent: vi.fn(async () => undefined),
      deleteEventBlock: vi.fn(async () => ({ id })),
      deleteLocalCalendar: vi.fn(async () => undefined),
      getEvent: vi.fn(async () => ({ id })),
      list: vi.fn(async () => [calendar]),
      listEvents: vi.fn(async () => []),
      previewCommitment: vi.fn(async () => proposal),
      restoreEvent: vi.fn(async () => ({ id })),
      setSelected: vi.fn(async () => calendar),
      upsertAttentionItem: vi.fn(async () => ({ id })),
      updateEvent: vi.fn(async () => ({ id })),
      updateEventBlock: vi.fn(async () => ({ id })),
      updateLocalCalendar: vi.fn(async () => calendar),
    };
    app.use("*", async (context, next) => {
      context.set("principal", {
        actorId: id,
        actorType,
        scopes,
        userId: id,
      });
      context.set("requestId", "calendar-route-test");
      await next();
    });
    app.onError(errorResponse);
    registerCalendarRoutes({
      app,
      calendar: calendarService as unknown as ReturnType<typeof createCalendarService>,
      mutationContext: (context) => ({
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
      stewardship: {
        createReview: vi.fn(),
        getStatus: vi.fn(),
      } as unknown as ReturnType<typeof createCalendarStewardshipService>,
      today: unusedToday,
    });
    const request = (path: string, init?: RequestInit) =>
      app.request(path, { headers: { "content-type": "application/json" }, ...init });

    const deniedPreview = await request("/v1/calendars/commitments/preview", {
      body: JSON.stringify({ candidate }),
      method: "POST",
    });
    expect(deniedPreview.status).toBe(403);
    expect(calendarService.previewCommitment).not.toHaveBeenCalled();

    scopes = new Set<AccessScope>(["calendar:read"]);
    const previewResponse = await request("/v1/calendars/commitments/preview", {
      body: JSON.stringify({ candidate }),
      method: "POST",
    });
    expect(previewResponse.status).toBe(200);
    expect(calendarService.previewCommitment).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ candidate, requestedPolicy: "preview" }),
    );

    const deniedWrite = await request("/v1/calendars", {
      body: JSON.stringify({ color: null, name: "Local", timezone: "UTC" }),
      method: "POST",
    });
    expect(deniedWrite.status).toBe(403);

    scopes = new Set<AccessScope>(["calendar:read", "calendar:write"]);
    const writeResponse = await request("/v1/calendars", {
      body: JSON.stringify({ color: null, name: "Local", timezone: "UTC" }),
      method: "POST",
    });
    expect(writeResponse.status).toBe(201);
    expect(calendarService.createLocalCalendar).toHaveBeenCalled();

    const attentionResponse = await request(`/v1/events/${id}/attention`, {
      body: JSON.stringify({
        expiresAt: null,
        importance: "high",
        kind: "upcoming",
        occursAt: now,
        summary: "Starts soon.",
        title: "Upcoming commitment",
      }),
      method: "PUT",
    });
    expect(attentionResponse.status).toBe(200);
    expect(calendarService.upsertAttentionItem).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ kind: "upcoming", title: "Upcoming commitment" }),
      expect.objectContaining({ requestId: "calendar-route-test" }),
    );

    const unblockResponse = await request(`/v1/events/${id}/blocks/${id}/trash`, {
      body: JSON.stringify({
        expectedBlockUpdatedAt: now,
        expectedUpdatedAt: now,
      }),
      method: "POST",
    });
    expect(unblockResponse.status).toBe(200);
    expect(calendarService.deleteEventBlock).toHaveBeenCalledWith(
      id,
      id,
      expect.objectContaining({ requestId: "calendar-route-test" }),
      { expectedBlockUpdatedAt: now, expectedUpdatedAt: now },
    );

    actorType = "user";
    const legacyDeleteResponse = await request(`/v1/events/${id}`, { method: "DELETE" });
    expect(legacyDeleteResponse.status).toBe(204);
    expect(calendarService.deleteEvent).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ requestId: "calendar-route-test" }),
      {},
    );

    const invalidOptionalBody = await request(`/v1/events/${id}/restore`, {
      body: "{",
      method: "POST",
    });
    expect(invalidOptionalBody.status).toBe(400);
    expect(calendarService.restoreEvent).not.toHaveBeenCalled();
  });
});

it("limits time checks to scoped owners and validates self ownership before exclusion", async () => {
  const app = new Hono<AppEnv>();
  const principal = {
    actorId: id,
    actorType: "user" as "user" | "agent",
    userId: id,
    scopes: new Set<AccessScope>(["calendar:read"]),
  };
  const getEvent = vi.fn(async () => {
    throw new AppError("not_found", "Event not found.");
  });
  const timeCheck = vi.fn(async () => ({ state: "busy" }));
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", "time-check");
    await next();
  });
  app.onError(errorResponse);
  registerCalendarRoutes({
    app,
    calendar: { getEvent } as unknown as ReturnType<typeof createCalendarService>,
    today: { timeCheck } as unknown as ReturnType<typeof createCalendarTodayService>,
    stewardship: {} as ReturnType<typeof createCalendarStewardshipService>,
    mutationContext: (c) => ({ principal: c.get("principal"), requestId: "time-check" }),
  });
  const path = "/v1/calendars/time-check?startsAt=2026-12-09T17:00:00Z&endsAt=2026-12-09T18:00:00Z";
  const checked = await app.request(path);
  expect(checked.headers.get("cache-control")).toBe("no-store");
  expect(await checked.json()).toEqual({ state: "busy" });
  principal.actorType = "agent";
  expect((await app.request(path)).status).toBe(403);
  principal.actorType = "user";
  principal.scopes.clear();
  expect((await app.request(path)).status).toBe(403);
  principal.scopes.add("calendar:read");
  expect((await app.request(`${path}&excludeEventId=${accountId}`)).status).toBe(404);
  expect(getEvent).toHaveBeenCalledWith(accountId, id);
  expect(timeCheck).toHaveBeenCalledTimes(1);
});
