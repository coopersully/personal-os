import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  appearanceIconNames,
  appearanceKindSchema,
  idSchema,
  setAppearanceInputSchema,
  todayPreferenceSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const wallTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a 24-hour time such as 07:30");
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Settings and small answers the person gives in the app, for an agent they direct. */
export function registerPersonalSettingsTools(server: McpServer, api: PersonalOsApiClient) {
  const readToday = async () => {
    const [setup, dashboard] = await Promise.all([api.getTodaySetup(), api.getTodayDashboard()]);
    return {
      morningBriefing: {
        enabled: setup.morningBriefing.enabled,
        time: clock(setup.morningBriefing.minute),
      },
      decisionAlerts: setup.decisionAlerts.enabled,
      dayStartsAtHour: dashboard.morningHour,
      weeklyReview: dashboard.weeklyReviewEnabled,
      cards: { shown: dashboard.slots.filter(Boolean), preferences: dashboard.preferences },
    };
  };

  server.registerTool(
    "get_today_settings",
    {
      title: "Get Today settings",
      description:
        "Read how Today is set up: the morning briefing and its time, alerts for decisions about to close, the hour the day starts, the weekly check-in and which cards show.",
      inputSchema: z.object({}),
    },
    async () => apiResult(readToday),
  );

  server.registerTool(
    "update_today_settings",
    {
      title: "Update Today settings",
      description:
        "Change only the Today settings you give, and return them all. Times are 24-hour in the person's time zone. A card can be shown or hidden for today, always hidden, pinned to a slot, unpinned, or put back to auto.",
      inputSchema: z
        .object({
          morningBriefing: z
            .object({ enabled: z.boolean().optional(), time: wallTime.optional() })
            .strict()
            .optional(),
          decisionAlerts: z.boolean().optional(),
          dayStartsAtHour: z.int().min(0).max(23).optional(),
          weeklyReview: z.boolean().optional(),
          card: todayPreferenceSchema.pick({ card: true, action: true, slot: true }).optional(),
        })
        .strict(),
    },
    async ({ morningBriefing, decisionAlerts, dayStartsAtHour, weeklyReview, card }) =>
      apiResult(async () => {
        if (morningBriefing) {
          const { enabled, time } = morningBriefing;
          await api.updateMorningBriefing({
            ...(enabled === undefined ? {} : { enabled }),
            ...(time === undefined ? {} : { minute: minuteOf(time) }),
          });
        }
        if (decisionAlerts !== undefined)
          await api.updateDecisionAlerts({ enabled: decisionAlerts });
        // Each of these moves the dashboard to its next revision, so each reads the one before it.
        const version = async () => {
          const { date, revision } = await api.getTodayDashboard();
          return { date, revision };
        };
        if (dayStartsAtHour !== undefined)
          await api.updateMorningTime({ ...(await version()), morningHour: dayStartsAtHour });
        if (weeklyReview !== undefined)
          await api.updateTodayPreference({
            ...(await version()),
            weeklyReviewEnabled: weeklyReview,
          });
        if (card) await api.updateTodayPreference({ ...(await version()), ...card });
        return readToday();
      }),
  );

  server.registerTool(
    "get_reminder_settings",
    {
      title: "Get reminder settings",
      description:
        "Read whether new tasks and new reminders keep alerting until they are done, unless one says otherwise.",
      inputSchema: z.object({}),
    },
    async () => apiResult(() => api.getActiveReminderPreferences()),
  );

  server.registerTool(
    "update_reminder_settings",
    {
      title: "Update reminder settings",
      description:
        "Choose whether new tasks, new reminders or both keep alerting until they are done. What you leave out stays as it is, and existing tasks and reminders do not change.",
      inputSchema: z
        .object({ newTasks: z.boolean().optional(), newReminders: z.boolean().optional() })
        .strict(),
    },
    async ({ newTasks, newReminders }) =>
      apiResult(async () => {
        const now = await api.getActiveReminderPreferences();
        return api.saveActiveReminderPreferences({
          defaultTaskActiveReminder: newTasks ?? now.defaultTaskActiveReminder,
          defaultReminderActiveReminder: newReminders ?? now.defaultReminderActiveReminder,
          expectedRevision: now.revision,
        });
      }),
  );

  server.registerTool(
    "list_icons_and_colors",
    {
      title: "List icons and colors",
      description:
        "Read the icon, color and short description chosen for lists, projects, goals, habits, rituals, calendars, Mail lists and Finances records, for the workspaces you can read. Anything not listed has the standard look.",
      inputSchema: z.object({}),
    },
    async () => apiResult(async () => ({ items: await api.listAppearances() })),
  );

  const look = setAppearanceInputSchema.shape;
  server.registerTool(
    "set_icon_and_color",
    {
      title: "Set an icon and color",
      description: `Give one record an icon, a color such as #3b82f6 or a short description. What you leave out stays; null goes back to the standard look. Icons: ${appearanceIconNames.join(", ")}.`,
      inputSchema: z.object({
        kind: appearanceKindSchema,
        id: idSchema,
        icon: look.icon,
        color: z
          .string()
          .regex(/^#[0-9a-f]{6}$/i)
          .nullable()
          .optional(),
        description: z.string().trim().max(500).nullable().optional(),
      }),
    },
    async ({ kind, id, ...input }) => apiResult(() => api.setAppearance(kind, id, input)),
  );

  const workspace = z.enum(["tasks", "calendar"]);
  server.registerTool(
    "list_schedule_suggestions",
    {
      title: "List time suggestions",
      description:
        "Read the suggested times waiting for the person's yes or no in Tasks or Calendar, each with its id, the task or event, the new time and why.",
      inputSchema: z.object({ workspace }),
    },
    async (input) =>
      apiResult(async () => ({ suggestions: await api.listScheduleProposals(input.workspace) })),
  );
  server.registerTool(
    "answer_schedule_suggestion",
    {
      title: "Answer a time suggestion",
      description:
        "Answer one suggested time for the person: yes moves the task or event, no leaves it, undo takes the answer back shortly after. Answer only when the person said which, never your own suggestion.",
      inputSchema: z.object({ workspace, id: idSchema, answer: z.enum(["yes", "no", "undo"]) }),
    },
    async (input) =>
      apiResult(async () => {
        const current = await api.getScheduleProposal(input.workspace, input.id);
        return input.answer === "undo"
          ? api.undoScheduleProposal(input.workspace, input.id, current.decisionRevision)
          : api.answerScheduleProposal(
              input.workspace,
              input.id,
              input.answer === "yes" ? "accept" : "decline",
              current.decisionRevision,
            );
      }),
  );
}
