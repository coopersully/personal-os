import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const id = "11111111-1111-4111-8111-111111111111";
const trackerId = "22222222-2222-4222-8222-222222222222";
const step = { id: "teeth", label: "Brush teeth", kind: "checkbox" };
const habit = { id, trackerId, revision: 4, week: { start: "2026-12-21" } };
const suggestion = {
  habitId: id,
  weekStart: "2026-12-21",
  evidence: "0/3",
  startsAt: "2026-12-26T18:00:00.000Z",
};
const ritual = {
  id,
  revision: 2,
  title: "Morning",
  time: "07:30",
  enabled: true,
  notify: false,
  reminderTime: "07:45",
  owner: "today",
  template: "morning",
  trigger: "schedule",
  eventKind: null,
  windowEnds: "next_ritual",
  liveActivity: true,
  timeZone: "America/New_York",
  steps: [step],
};

async function connect(api: Record<string, unknown>) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(["tracking:read", "tracking:write"]),
    readOnly: false,
    timeZone: "America/New_York",
  });
  const client = new Client({ name: "habits-test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  onTestFinished(async () => {
    await client.close();
    await server.close();
  });
  return (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
}
const text = (output: { content?: unknown }) => JSON.stringify(output.content);

function habitsApi() {
  return {
    listHabits: vi.fn(async () => ({ habits: [habit], suggestions: [suggestion] })),
    createHabit: vi.fn(async (input: unknown) => input),
    updateHabit: vi.fn(async () => habit),
    checkInHabit: vi.fn(async () => habit),
    trashObservation: vi.fn(async () => ({})),
    restoreObservation: vi.fn(async () => ({})),
    answerHabitSuggestion: vi.fn(async () => ({ status: "accepted" })),
    undoHabitSuggestion: vi.fn(async () => undefined),
  };
}

it("adds a habit from a name and a target, and changes one at the revision it has now", async () => {
  const api = habitsApi();
  const call = await connect(api);
  await call("save_habit", { name: "Walk", daysPerWeek: 3, kind: "duration", unit: "minutes" });
  expect(api.createHabit).toHaveBeenCalledWith({
    id: expect.any(String),
    name: "Walk",
    daysPerWeek: 3,
    kind: "duration",
    unit: "minutes",
  });
  await call("save_habit", {
    name: "Walk",
    daysPerWeek: 3,
    cue: "after lunch",
    sessionMinutes: 20,
  });
  expect(api.createHabit).toHaveBeenLastCalledWith(
    expect.objectContaining({ cue: "after lunch", sessionMinutes: 20 }),
  );
  await call("save_habit", { id, paused: true });
  expect(api.updateHabit).toHaveBeenCalledWith(id, { paused: true, expectedRevision: 4 });

  for (const [args, message] of [
    [{ name: "Walk" }, "needs a name and daysPerWeek"],
    [{ id, kind: "count" }, "kind and unit are fixed"],
    [{ id: trackerId, name: "Gone" }, "No habit with that id"],
  ] as const) {
    const output = await call("save_habit", args);
    expect(output.isError).toBe(true);
    expect(text(output)).toContain(message);
  }
});

it("logs a check-off or an amount, and trashes or restores an entry", async () => {
  const api = habitsApi();
  const call = await connect(api);
  await call("log_habit", { habitId: id, date: "2026-12-25" });
  expect(api.checkInHabit).toHaveBeenCalledWith(id, {
    entryId: expect.any(String),
    date: "2026-12-25",
    value: true,
  });
  await call("log_habit", { habitId: id, date: "2026-12-25", value: 30, entryId: trackerId });
  expect(api.checkInHabit).toHaveBeenLastCalledWith(id, {
    entryId: trackerId,
    date: "2026-12-25",
    value: 30,
  });
  await call("remove_habit_entry", { entryId: "e1", revision: 1 });
  await call("remove_habit_entry", { entryId: "e1", revision: 2, restore: true });
  expect(api.trashObservation).toHaveBeenCalledWith(
    expect.objectContaining({ id: "e1", expectedRevision: 1 }),
  );
  expect(api.restoreObservation).toHaveBeenCalledWith(
    expect.objectContaining({ id: "e1", expectedRevision: 2 }),
  );
});

it("answers the open suggestion with its own evidence, and undoes an answer", async () => {
  const api = habitsApi();
  const call = await connect(api);
  const { habitId: _, ...evidence } = suggestion;
  await call("answer_habit_suggestion", { habitId: id, answer: "yes" });
  expect(api.answerHabitSuggestion).toHaveBeenCalledWith(id, { ...evidence, answer: "accepted" });
  await call("answer_habit_suggestion", { habitId: id, answer: "no" });
  expect(api.answerHabitSuggestion).toHaveBeenLastCalledWith(id, {
    ...evidence,
    answer: "dismissed",
  });
  await call("answer_habit_suggestion", { habitId: id, answer: "undo" });
  expect(api.undoHabitSuggestion).toHaveBeenCalledWith(id, "2026-12-21");

  for (const answer of ["yes", "undo"])
    expect((await call("answer_habit_suggestion", { habitId: trackerId, answer })).isError).toBe(
      true,
    );
});

it("runs one timer per habit from start to a logged or discarded end", async () => {
  let sessions: Record<string, unknown>[] = [];
  const api = {
    ...habitsApi(),
    listTrackerSessions: vi.fn(async () => ({ sessions })),
    startTrackerSession: vi.fn(async () => ({})),
    moveTrackerSession: vi.fn(async () => ({})),
    confirmTrackerSession: vi.fn(async () => ({})),
    discardTrackerSession: vi.fn(async () => ({})),
  };
  const call = await connect(api);
  const timer = (action: string, more = {}) =>
    call("run_habit_timer", { habitId: id, action, ...more });

  expect(text(await timer("pause"))).toContain("No timer is running");
  await timer("start");
  expect(api.startTrackerSession).toHaveBeenCalledWith({
    id: expect.any(String),
    trackerId,
    timeZone: "America/New_York",
  });
  sessions = [{ id: "s1", trackerId, outcome: null, status: "running", revision: 3 }];
  await timer("start");
  expect(api.startTrackerSession).toHaveBeenCalledTimes(1);
  await timer("pause");
  expect(api.moveTrackerSession).toHaveBeenCalledWith("s1", "pause", 3);
  await timer("finish", { minutes: 25 });
  expect(api.moveTrackerSession).toHaveBeenLastCalledWith("s1", "stop", 3);
  expect(api.confirmTrackerSession).toHaveBeenCalledWith("s1", {
    confirmationRevision: 1,
    correctedMinutes: 25,
  });
  // One already stopped on the phone only needs its ending.
  sessions = [{ id: "s2", trackerId, outcome: null, status: "stopped", revision: 5 }];
  await timer("finish");
  expect(api.confirmTrackerSession).toHaveBeenLastCalledWith("s2", { confirmationRevision: 1 });
  await timer("discard");
  expect(api.discardTrackerSession).toHaveBeenCalledWith("s2");
  expect(api.moveTrackerSession).toHaveBeenCalledTimes(2);
});

it("sets a ritual up without touching what was not asked about", async () => {
  const api = {
    listRituals: vi.fn(async () => ({ rituals: [ritual] })),
    saveRitual: vi.fn(async () => ritual),
  };
  const call = await connect(api);
  expect((await call("list_rituals", {})).structuredContent).toMatchObject({
    result: { rituals: [{ title: "Morning" }] },
  });
  await call("save_ritual", { id, time: "08:00" });
  const { id: _, revision: __, ...kept } = ritual;
  expect(api.saveRitual).toHaveBeenCalledWith(id, {
    ...kept,
    time: "08:00",
    expectedRevision: 2,
    requestId: expect.any(String),
    deviceId: "agent",
  });
  await call("save_ritual", { title: "Lunch", time: "12:00", steps: [step] });
  expect(api.saveRitual).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({
      owner: "today",
      template: null,
      expectedRevision: 0,
      enabled: true,
      notify: true,
      timeZone: "America/New_York",
    }),
  );
  expect((await call("save_ritual", { title: "Lunch" })).isError).toBe(true);
  expect((await call("save_ritual", { id: trackerId, title: "Gone" })).isError).toBe(true);
  expect(api.saveRitual).toHaveBeenCalledTimes(2);
});
