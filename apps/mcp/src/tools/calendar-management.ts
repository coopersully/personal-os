import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  createCalendarReviewInputSchema,
  createLocalCalendarInputSchema,
  idSchema,
  updateLocalCalendarInputSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** Calendar-owned management; provider and writeability checks remain in the API. */
export function registerCalendarManagementTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "create_calendar",
    {
      title: "Create calendar",
      description:
        "Create a local calendar with a name, optional color, and IANA timezone. Returns its canonical ID for event creation. Requires calendar:write; this direct scoped operation does not require review bypass.",
      inputSchema: createLocalCalendarInputSchema,
    },
    async (input) => apiResult(() => api.createCalendar(input)),
  );
  server.registerTool(
    "update_calendar",
    {
      title: "Update calendar",
      description:
        "Update a local calendar's name, color, or IANA timezone. Omitted fields are unchanged; null clears color. Provider calendars retain their provider's authority. Requires calendar:write.",
      inputSchema: updateLocalCalendarInputSchema.safeExtend({ calendarId: idSchema }),
    },
    async ({ calendarId, ...input }) => apiResult(() => api.updateCalendar(calendarId, input)),
  );
  server.registerTool(
    "delete_calendar",
    {
      title: "Delete local calendar",
      description:
        "Delete an owned local calendar and its events. Inspect list_calendars and list_events first; deletion is not recoverable through this tool. Provider calendars cannot be deleted here. Requires calendar:write.",
      inputSchema: { calendarId: idSchema },
    },
    async ({ calendarId }) =>
      apiResult(async () => {
        await api.deleteCalendar(calendarId);
        return { deleted: true, calendarId };
      }),
  );
  server.registerTool(
    "set_calendar_selection",
    {
      title: "Set calendar selection",
      description:
        "Include or exclude an owned calendar in selected-calendar views without deleting its events. Requires calendar:write; return the updated calendar for verification.",
      inputSchema: { calendarId: idSchema, selected: z.boolean() },
    },
    async ({ calendarId, selected }) =>
      apiResult(() => api.setCalendarSelected(calendarId, selected)),
  );
  server.registerTool(
    "get_calendar_status",
    {
      title: "Get Calendar status",
      description:
        "Read Calendar readiness, source health, outstanding work and recovery. Requires calendar:read; does not change calendar material.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getCalendarStatus()),
  );
  server.registerTool(
    "get_calendar_today",
    {
      title: "Get Calendar today",
      description:
        "Read what is next, the rest of today and what later this week affects today, as Calendar shows them: the next commitment on the person's own calendars with minutes until it starts, events in progress, today's remaining events in time order, all-day events, open Tasks due and own all-day events from tomorrow through the end of the account's week, today's free blocks with their length, and today's checks: each meal window and whether it has room, the longest stretch with no break when it overloads the day, and open Tasks due today against the rest of today's free time. A meal already on the calendar counts as room for it and as a break, and an event that only marks work hours does not take up free time. The checks only point things out and change nothing. Free time includes busy periods on hidden primary or writable calendars and counts overlaps once. Other people's read-only calendars do not reduce it. Offer free blocks and interpret capacity checks only when freeTime.coverage.complete is true. Missing or incomplete coverage leaves availability unknown, even when no free blocks are listed. Requires calendar:read; deadlines from Tasks also need tasks:read.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getCalendarToday()),
  );
  server.registerTool(
    "get_calendar_review",
    {
      title: "Get Calendar review",
      description:
        "Read a bounded Calendar review for the supplied maintenance scope. This computes a review without changing events. Requires calendar:read.",
      inputSchema: createCalendarReviewInputSchema,
    },
    async (input) => apiResult(() => api.createCalendarReview(input)),
  );
}
