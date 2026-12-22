import { randomUUID } from "node:crypto";
import { calendarWeekCandidates, type WeekReaders as Readers } from "./calendar-week.js";

type Request = Parameters<typeof calendarWeekCandidates>[0];
type Capacity = NonNullable<Awaited<ReturnType<Readers["capacity"]>>>;
type Picks = NonNullable<Awaited<ReturnType<Readers["currentPicks"]>>>;

const ids = new Map<string, string>();
function id(label: string) {
  const value = ids.get(label) ?? randomUUID();
  ids.set(label, value);
  return value;
}

const request: Request = {
  userId: "owner",
  weekOf: "2026-03-02",
  zone: "America/New_York",
  now: new Date("2026-03-02T01:00:00Z"), // Still Sunday in New York.
  scopes: new Set(["calendar:read", "tasks:read"]),
  optedIn: true,
  skippedWeeks: [],
};
const at = (minutes: number) => new Date(Date.parse("2026-03-02T13:00:00Z") + minutes * 60_000);
const gap = (start: number, end: number) => ({ from: at(start), to: at(end) });
const task = (taskId: string, estimateMinutes: number | null = 30) => ({
  taskId: id(taskId),
  taskRevision: 3,
  readinessRevision: 4,
  scheduledAt: null,
  dueAt: null,
  estimateMinutes,
});
const batch: Picks = {
  weekOf: request.weekOf,
  pickedAt: "2026-03-02T00:00:00Z",
  pickId: id("batch"),
  pickRevision: 2,
  picks: [task("first")],
};
function capacity(): Capacity {
  return {
    userId: request.userId,
    weekOf: request.weekOf,
    availability: {
      zone: request.zone,
      revision: "p1",
      coverage: { complete: true, reasons: [] },
      windows: [gap(-60, 840)],
    },
    budgetRevision: "limits",
    remainingTaskSlots: 6,
    reservations: [],
  };
}
function readers(picks: Picks | null = batch, room = capacity()) {
  return {
    currentPicks: vi.fn<Readers["currentPicks"]>(async () => picks),
    capacity: vi.fn<Readers["capacity"]>(async () => room),
  };
}

describe("Calendar's weekly candidates", () => {
  it("waits for this Monday's picks and returns the same read-only candidates on retry across DST", async () => {
    const read = readers();
    read.currentPicks
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...batch, weekOf: "2026-02-23" });
    expect(await calendarWeekCandidates(request, read)).toEqual({ status: "waiting" });
    expect(await calendarWeekCandidates(request, read)).toEqual({ status: "stale" });
    expect(read.capacity).not.toHaveBeenCalled();
    const preview = await calendarWeekCandidates(request, read);
    expect(read.currentPicks).toHaveBeenCalledWith("owner", "2026-03-02");
    expect(read.capacity).toHaveBeenCalledWith(
      {
        userId: "owner",
        weekOf: request.weekOf,
        now: request.now,
        from: new Date("2026-03-02T05:00:00Z"),
        to: new Date("2026-03-09T04:00:00Z"),
      },
      batch,
    );
    expect(preview).toMatchObject({
      status: "ready",
      userId: "owner",
      weekOf: "2026-03-02",
      pickId: id("batch"),
      pickRevision: 2,
      availabilityRevision: "p1",
      budgetRevision: "limits",
      candidates: [{ taskId: id("first"), taskRevision: 3, readinessRevision: 4, ...gap(0, 30) }],
    });
    expect(await calendarWeekCandidates(request, read)).toEqual(preview);
  });

  it("refuses unauthorized, skipped, disabled and wrong-week reads before either source", async () => {
    const read = readers();
    for (const [change, status] of [
      [{ scopes: new Set(["calendar:read"] as const) }, "denied"],
      [{ scopes: new Set(["tasks:read"] as const) }, "denied"],
      [{ skippedWeeks: [request.weekOf] }, "skipped"],
      [{ optedIn: false }, "skipped"],
      [{ weekOf: "2026-03-03" }, "wrong_week"],
      [{ now: new Date("2026-03-09T05:00:00Z") }, "wrong_week"],
    ] as const)
      expect(await calendarWeekCandidates({ ...request, ...change }, read)).toEqual({ status });
    expect(read.currentPicks).not.toHaveBeenCalled();
    expect(read.capacity).not.toHaveBeenCalled();
    const next = {
      ...request,
      now: new Date("2026-03-08T18:00:00Z"),
      weekOf: "2026-03-09",
      skippedWeeks: [request.weekOf],
    };
    const room = capacity();
    room.weekOf = next.weekOf;
    room.availability.windows = [
      { from: new Date("2026-03-09T12:00:00Z"), to: new Date("2026-03-09T14:00:00Z") },
    ];
    const nextRead = readers({ ...batch, weekOf: next.weekOf }, room);
    expect(await calendarWeekCandidates(next, nextRead)).toMatchObject({
      status: "ready",
      candidates: [{ taskId: id("first"), from: new Date("2026-03-09T12:00:00Z") }],
    });
  });

  it("plans what is left of this week from the next quarter hour", async () => {
    const read = readers({ ...batch, pickedAt: "2026-03-02T00:00:00Z" });
    // 10:10 on Monday in New York.
    expect(
      await calendarWeekCandidates({ ...request, now: new Date("2026-03-02T15:10:00Z") }, read),
    ).toMatchObject({ status: "ready", candidates: [gap(135, 165)] });
  });

  it("spreads tasks to the least planned day that still meets each deadline", async () => {
    const room = capacity();
    const day = 24 * 60;
    room.availability.windows = [gap(0, 240), gap(day, day + 240)];
    const read = readers(
      {
        ...batch,
        picks: [
          task("a", 60),
          task("b", 60),
          { ...task("c"), dueAt: at(600).toISOString() },
          task("d"),
        ],
      },
      room,
    );
    expect(await calendarWeekCandidates(request, read)).toMatchObject({
      candidates: [
        { taskId: id("a"), ...gap(0, 60) },
        { taskId: id("b"), ...gap(day, day + 60) },
        { taskId: id("c"), ...gap(60, 90) },
        { taskId: id("d"), ...gap(day + 60, day + 90) },
      ],
    });
  });

  it("offers the last local Sunday morning after the clocks change and excludes the following Monday", async () => {
    const room = capacity();
    room.availability.windows = [
      { from: new Date("2026-03-08T10:00:00Z"), to: new Date("2026-03-08T13:00:00Z") },
      { from: new Date("2026-03-09T12:00:00Z"), to: new Date("2026-03-09T15:00:00Z") },
    ];
    const result = await calendarWeekCandidates(
      request,
      readers({ ...batch, picks: [task("fits"), task("over", 1)] }, room),
    );
    expect(result).toMatchObject({
      candidates: [
        {
          taskId: id("fits"),
          from: new Date("2026-03-08T12:00:00Z"),
          to: new Date("2026-03-08T12:30:00Z"),
        },
      ],
      missing: [{ taskId: id("over"), reason: "capacity" }],
    });
  });

  it("rejects old revisions, duplicate picks, stale occupancy and a changed planning zone", async () => {
    const stale = { ...request, expectedPick: { pickId: id("batch"), pickRevision: 1 } };
    expect(await calendarWeekCandidates(stale, readers())).toEqual({ status: "stale" });
    for (const partial of [
      { pickRevision: 0 },
      { pickId: "unknown" },
      { pickedAt: "2026-03-02T01:00:01Z" },
      { pickedAt: "not a timestamp" },
      { picks: [{ ...task("x"), taskId: "missing" }] },
      { picks: [{ ...task("x"), dueAt: "2026-03-02" }] },
      { picks: [{ ...task("x"), readinessRevision: 0 }] },
      { picks: [task("x", -3)] },
      { picks: [task("x"), task("x")] },
      { picks: [{ ...task("x"), scheduledAt: at(0).toISOString() }] },
    ]) {
      expect(await calendarWeekCandidates(request, readers({ ...batch, ...partial }))).toEqual({
        status: "stale",
      });
    }
    const room = capacity();
    room.availability.zone = "UTC";
    expect(await calendarWeekCandidates(request, readers(batch, room))).toEqual({
      status: "stale",
    });
    room.availability.zone = request.zone;
    room.availability.coverage = { complete: false, reasons: ["stale"] };
    expect(await calendarWeekCandidates(request, readers(batch, room))).toEqual({
      status: "incomplete",
      coverage: room.availability.coverage,
    });
  });

  it("waits for capacity and refuses mismatched or inconsistent receipts", async () => {
    const read = readers();
    read.capacity.mockResolvedValueOnce(null);
    expect(await calendarWeekCandidates(request, read)).toEqual({ status: "waiting" });
    const expectedCapacity = { availabilityRevision: "p1", budgetRevision: "limits" };
    const retry = { ...request, expectedCapacity };
    const room = capacity();
    for (const change of [
      { userId: "other" },
      { weekOf: "2026-02-23" },
      { budgetRevision: "new limits" },
      { remainingTaskSlots: -1 },
      { ownerWindows: [gap(20, 10)] },
      { availability: { ...room.availability, revision: "new occupancy" } },
      { availability: { ...room.availability, windows: [gap(1, Number.NaN)] } },
      {
        availability: {
          ...room.availability,
          coverage: { complete: true, reasons: ["stale" as const] },
        },
      },
    ]) {
      expect(await calendarWeekCandidates(retry, readers(batch, { ...room, ...change }))).toEqual({
        status: "stale",
      });
    }
    expect((await calendarWeekCandidates(retry, read)).status).toBe("ready");
  });

  it("intersects owner windows with P1 meals and buffers before halving the available time", async () => {
    const room = capacity();
    // 09:00–14:00 allowed. P1 protects a 15-minute buffer, then lunch 11:00–12:00.
    room.ownerWindows = [gap(60, 360), gap(90, 240)];
    room.availability.windows = [gap(-60, 60), gap(75, 180), gap(240, 840)];
    const picks = [task("morning", 90), task("afternoon", 22), task("extra", 1)];
    expect(await calendarWeekCandidates(request, readers({ ...batch, picks }, room))).toMatchObject(
      {
        candidates: [
          { taskId: id("morning"), ...gap(75, 165) },
          { taskId: id("afternoon"), ...gap(240, 262) },
        ],
        missing: [{ taskId: id("extra"), reason: "capacity" }],
      },
    );
    room.ownerWindows = [];
    expect(await calendarWeekCandidates(request, readers(batch, room))).toMatchObject({
      candidates: [],
      missing: [{ taskId: id("first"), reason: "capacity" }],
    });
  });

  it("keeps the waking ceiling even when owner windows extend beyond it", async () => {
    const room = capacity();
    room.ownerWindows = [gap(-60, 840)];
    const picks = [task("first", 360), task("extra", 1)];
    expect(await calendarWeekCandidates(request, readers({ ...batch, picks }, room))).toMatchObject(
      {
        candidates: [{ taskId: id("first"), ...gap(0, 360) }],
        missing: [{ taskId: id("extra"), reason: "capacity" }],
      },
    );
  });

  it("keeps unknown estimates and dependencies out, respects deadlines and requires a continuous gap", async () => {
    const picks = [
      task("unknown", null),
      { ...task("blocked"), readinessRevision: null },
      task("long", 45),
      { ...task("late"), dueAt: at(20).toISOString() },
      task("fits"),
    ];
    const room = capacity();
    room.availability.windows = [gap(0, 30), gap(60, 90), gap(120, 150), gap(720, 900)];
    const result = await calendarWeekCandidates(request, readers({ ...batch, picks }, room));
    expect(result).toMatchObject({
      candidates: [{ taskId: id("fits"), ...gap(0, 30) }],
      missing: [
        { taskId: id("unknown"), reason: "unknown_duration" },
        { taskId: id("blocked"), reason: "unchecked_readiness" },
        { taskId: id("long"), reason: "no_window" },
        { taskId: id("late"), reason: "no_window" },
      ],
    });
  });

  it("counts a mirrored accepted hold once and protects a waiting proposal without offering it again", async () => {
    const room = capacity();
    room.availability.windows = [gap(60, 240)];
    const hold = {
      weekOf: request.weekOf,
      taskId: id("held"),
      state: "accepted" as const,
      ...gap(0, 60),
    };
    room.reservations = [
      hold,
      { ...hold },
      {
        weekOf: request.weekOf,
        taskId: id("pending"),
        cardId: "card",
        state: "waiting",
        ...gap(60, 90),
      },
    ];
    const picks = [task("held"), task("pending"), task("next"), task("extra", 1)];
    // Two hours of the original four are available for planning. Ninety minutes are spoken for.
    const result = await calendarWeekCandidates(request, readers({ ...batch, picks }, room));
    expect(result).toMatchObject({
      candidates: [{ taskId: id("next"), ...gap(90, 120) }],
      missing: [{ taskId: id("extra"), reason: "capacity" }],
    });
    room.availability.windows = [gap(0, 240)];
    expect(await calendarWeekCandidates(request, readers(batch, room))).toEqual({
      status: "stale",
    });
  });

  it("refuses competing promises before budgeting, but permits retries and adjacent cards", async () => {
    const room = capacity();
    room.availability.windows = [gap(0, 240)];
    const first = {
      weekOf: request.weekOf,
      taskId: id("one"),
      cardId: "first",
      state: "waiting" as const,
      ...gap(0, 60),
    };
    const second = { ...first, taskId: id("two"), cardId: "second" };
    const picks = { ...batch, picks: [task("third", 60)] };
    const read = readers(picks, room);
    // Two distinct hour-long promises cannot count as one of the two budgeted hours.
    room.reservations = [first, second];
    expect(await calendarWeekCandidates(request, read)).toEqual({ status: "stale" });
    room.reservations = [{ ...second, ...gap(59, 119) }, first];
    expect(await calendarWeekCandidates(request, read)).toEqual({ status: "stale" });

    room.reservations = [first, { ...first }];
    expect(await calendarWeekCandidates(request, read)).toMatchObject({
      status: "ready",
      candidates: [{ taskId: id("third"), ...gap(60, 120) }],
    });
    room.reservations.push({ ...second, ...gap(60, 120) });
    expect(await calendarWeekCandidates(request, read)).toMatchObject({
      status: "ready",
      candidates: [],
      missing: [{ taskId: id("third"), reason: "capacity" }],
    });
  });

  it("counts each waiting card once and does not suppress previously reserved tasks next week", async () => {
    const room = capacity();
    room.remainingTaskSlots = 7;
    const waiting = {
      weekOf: request.weekOf,
      taskId: id("pending"),
      cardId: "one",
      state: "waiting" as const,
      ...gap(0, 30),
    };
    room.reservations = [
      waiting,
      { ...waiting },
      {
        ...waiting,
        cardId: "prior",
        weekOf: "2026-02-23",
        taskId: id("0"),
        ...gap(-10080, -10050),
      },
      { weekOf: "2026-02-23", taskId: id("1"), state: "accepted", ...gap(-10050, -10020) },
      { ...waiting, cardId: "outside", taskId: id("2"), ...gap(10080, 10110) },
    ];
    const picks = Array.from({ length: 7 }, (_, i) => task(String(i)));
    const result = await calendarWeekCandidates(request, readers({ ...batch, picks }, room));
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.candidates.map((item) => item.taskId)).toEqual(
        ["0", "1", "2", "3", "4", "5"].map(id),
      );
      expect(result.candidates[0]?.from).toEqual(at(30));
    }
    room.reservations.push({ ...waiting, ...gap(30, 60) });
    expect(await calendarWeekCandidates(request, readers(batch, room))).toEqual({
      status: "stale",
    });
  });

  it.each([
    [10, 7],
    [3, 3],
    [0, 0],
  ])("respects the seven-card ceiling with %i shared slots", async (remainingTaskSlots, count) => {
    const picks = Array.from({ length: 10 }, (_, i) => task(String(i)));
    const result = await calendarWeekCandidates(
      request,
      readers({ ...batch, picks }, { ...capacity(), remainingTaskSlots }),
    );
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.candidates).toHaveLength(count);
      expect(result.candidates.map((row) => row.from)).toEqual(
        Array.from({ length: count }, (_, i) => at(i * 30)),
      );
      expect(result.missing).toHaveLength(10 - count);
    }
  });
});
