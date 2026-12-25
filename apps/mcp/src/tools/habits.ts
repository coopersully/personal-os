import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  createHabitInputSchema,
  habitCheckInInputSchema,
  idSchema,
  ritualDefinitionInputSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const habitFields = createHabitInputSchema.shape;
const ritualFields = ritualDefinitionInputSchema.shape;

/** What the person can do with their habits and ritual setup, for an agent they direct. */
export function registerHabitTools(server: McpServer, api: PersonalOsApiClient, timeZone: string) {
  const habit = async (id: string) => {
    const found = (await api.listHabits()).habits.find((item) => item.id === id);
    if (!found) throw new Error("No habit with that id. Read list_habits for the current ones.");
    return found;
  };

  server.registerTool(
    "save_habit",
    {
      title: "Save a habit",
      description:
        "Add a habit, or change the one whose id you give. A new habit needs a name and daysPerWeek; kind is yes_no unless the person counts something. A new weekly target starts next Monday. Set paused or archived to stop or put away a habit; nothing logged is lost. Only the person can add a private habit.",
      inputSchema: z.object({
        id: idSchema.optional(),
        name: habitFields.name.optional(),
        cue: z.string().trim().min(1).max(240).nullable().optional(),
        daysPerWeek: habitFields.daysPerWeek.optional(),
        kind: z.enum(["yes_no", "count", "duration", "quantity"]).optional(),
        unit: z.string().trim().min(1).max(40).optional(),
        sessionMinutes: z.int().min(5).max(480).optional(),
        paused: z.boolean().optional(),
        archived: z.boolean().optional(),
      }),
    },
    async ({ id, kind, unit, ...fields }) =>
      apiResult(async () => {
        const given = Object.fromEntries(
          Object.entries(fields).filter(([, value]) => value !== undefined),
        ) as typeof fields;
        if (id) {
          if (kind || unit) throw new Error("A habit's kind and unit are fixed. Add a new habit.");
          return api.updateHabit(id, { ...given, expectedRevision: (await habit(id)).revision });
        }
        const { name, daysPerWeek, cue, sessionMinutes } = fields;
        if (!name || !daysPerWeek) throw new Error("A new habit needs a name and daysPerWeek.");
        return api.createHabit({
          id: randomUUID(),
          name,
          daysPerWeek,
          ...(cue === undefined ? {} : { cue }),
          ...(sessionMinutes === undefined ? {} : { sessionMinutes }),
          ...(kind === undefined ? {} : { kind }),
          ...(unit === undefined ? {} : { unit }),
        });
      }),
  );

  server.registerTool(
    "log_habit",
    {
      title: "Log a habit",
      description:
        "Record that the person did a habit on a day of this week, up to today. Log only what they told you or what a record they trust shows, never a guess. Leave value out for a check-off; give the amount for a counted, timed (minutes) or measured habit. Reuse entryId when retrying.",
      inputSchema: z.object({
        habitId: idSchema,
        date: habitCheckInInputSchema.shape.date,
        value: z.number().positive().max(1_000_000).optional(),
        entryId: idSchema.optional(),
      }),
    },
    async ({ habitId, date, value, entryId }) =>
      apiResult(() =>
        api.checkInHabit(habitId, { entryId: entryId ?? randomUUID(), date, value: value ?? true }),
      ),
  );

  server.registerTool(
    "remove_habit_entry",
    {
      title: "Remove or restore a habit entry",
      description:
        "Take one logged entry off a habit's day, or put it back with restore. Use the entry's id and revision from list_habits, or from this tool's own result when restoring. It goes to Trash and out of every total; only the person can erase it for good.",
      inputSchema: z.object({
        entryId: z.string().min(1).max(500),
        revision: z.int().positive(),
        restore: z.boolean().default(false),
      }),
    },
    async ({ entryId, revision, restore }) =>
      apiResult(() =>
        (restore ? api.restoreObservation : api.trashObservation)({
          id: entryId,
          expectedRevision: revision,
          requestId: randomUUID(),
        }),
      ),
  );

  server.registerTool(
    "answer_habit_suggestion",
    {
      title: "Answer a habit suggestion",
      description:
        "Answer the suggested time in list_habits for the person: yes plans one task at that time, no dismisses it for the week, undo takes the answer back. Answer only when the person said which. Yes and undo need Tasks access.",
      inputSchema: z.object({ habitId: idSchema, answer: z.enum(["yes", "no", "undo"]) }),
    },
    async ({ habitId, answer }) =>
      apiResult(async () => {
        const { habits, suggestions } = await api.listHabits();
        if (answer === "undo") {
          const week = habits.find((item) => item.id === habitId)?.week.start;
          if (!week) throw new Error("No habit with that id.");
          await api.undoHabitSuggestion(habitId, week);
          return { status: "open" };
        }
        const suggestion = suggestions.find((item) => item.habitId === habitId);
        if (!suggestion) throw new Error("There is no open suggestion for this habit.");
        const { weekStart, evidence, startsAt } = suggestion;
        return api.answerHabitSuggestion(habitId, {
          weekStart,
          evidence,
          startsAt,
          answer: answer === "yes" ? "accepted" : "dismissed",
        });
      }),
  );

  server.registerTool(
    "run_habit_timer",
    {
      title: "Run a habit timer",
      description:
        "Start, pause, resume, finish or discard the timer on a timed habit. Finish stops it and logs the active minutes, or the minutes you give when the person corrects them. Discard logs nothing.",
      inputSchema: z.object({
        habitId: idSchema,
        action: z.enum(["start", "pause", "resume", "finish", "discard"]),
        minutes: z.number().min(0).max(1440).optional(),
      }),
    },
    async ({ habitId, action, minutes }) =>
      apiResult(async () => {
        const { trackerId } = await habit(habitId);
        const open = (await api.listTrackerSessions()).sessions.find(
          (item) => item.trackerId === trackerId && item.outcome === null,
        );
        if (action === "start") {
          if (open) return { session: open };
          return api.startTrackerSession({ id: randomUUID(), trackerId, timeZone });
        }
        if (!open) throw new Error("No timer is running for this habit.");
        if (action === "pause" || action === "resume")
          return api.moveTrackerSession(open.id, action, open.revision);
        if (open.status !== "stopped") await api.moveTrackerSession(open.id, "stop", open.revision);
        if (action === "discard") return api.discardTrackerSession(open.id);
        return api.confirmTrackerSession(open.id, {
          confirmationRevision: 1,
          ...(minutes === undefined ? {} : { correctedMinutes: minutes }),
        });
      }),
  );

  server.registerTool(
    "list_rituals",
    {
      title: "List rituals",
      description:
        "Read the person's rituals (their morning and evening checklists) with each one's time, steps and whether it is on. Only the person answers, finishes or skips a ritual.",
      inputSchema: z.object({}),
    },
    async () => apiResult(() => api.listRituals()),
  );

  server.registerTool(
    "save_ritual",
    {
      title: "Set up a ritual",
      description:
        "Add a ritual, or change the one whose id you give: its title, time (HH:MM, 24-hour), steps, reminder or whether it is on. Steps you give replace all of them, so start from list_rituals and keep the ids of steps that stay. This changes the checklist only; answering it is the person's.",
      inputSchema: z.object({
        id: idSchema.optional(),
        title: ritualFields.title.optional(),
        enabled: z.boolean().optional(),
        time: ritualFields.time.optional(),
        notify: z.boolean().optional(),
        reminderTime: ritualFields.reminderTime,
        steps: ritualFields.steps.optional(),
      }),
    },
    async ({ id, ...change }) =>
      apiResult(async () => {
        const before = id
          ? (await api.listRituals()).rituals.find((ritual) => ritual.id === id)
          : undefined;
        if (id && !before) throw new Error("No ritual with that id. Read list_rituals first.");
        const title = change.title ?? before?.title;
        const time = change.time ?? before?.time;
        const steps = change.steps ?? before?.steps;
        if (!title || !time || !steps)
          throw new Error("A new ritual needs a title, a time and at least one step.");
        const reminderTime = change.reminderTime ?? before?.reminderTime;
        return api.saveRitual(id ?? randomUUID(), {
          requestId: randomUUID(),
          deviceId: "agent",
          expectedRevision: before?.revision ?? 0,
          owner: before?.owner ?? "today",
          template: before?.template ?? null,
          ...(before
            ? {
                trigger: before.trigger,
                eventKind: before.eventKind,
                windowEnds: before.windowEnds,
                liveActivity: before.liveActivity,
              }
            : {}),
          timeZone: before?.timeZone ?? timeZone,
          title,
          time,
          steps,
          enabled: change.enabled ?? before?.enabled ?? true,
          notify: change.notify ?? before?.notify ?? true,
          ...(reminderTime ? { reminderTime } : {}),
        });
      }),
  );
}
