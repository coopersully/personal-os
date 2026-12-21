import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { addCalendarEventFromMailSchema, surfaceCalendarConflictSchema } from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** The Calendar agent's own writes and the "added for you" list the app shows with Undo. */
export function registerCalendarAgentTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "add_calendar_event_from_mail",
    {
      title: "Add an event from an agreed time in Mail",
      description:
        "Calendar agent only. Pass the host from your instructions. Use the exact Mail message showing an agreed or given time for a ticket, booking, registration or explicit acceptance. Never guess a time. If the source or time is unclear, ask in the Calendar channel. Calendar setup must enable this evidence kind and automatic additions to the writable local default calendar. Adds one private event per message with Undo. Omits notes, attendees, conferencing and recurrence. Sends no invitations or other messages to anyone else. Retry with the same message. After a rename, reschedule, move, deletion or Undo, a matching forward returns a conflict.",
      inputSchema: addCalendarEventFromMailSchema,
    },
    async (input) => apiResult(() => api.addCalendarEventFromMail(input)),
  );
  server.registerTool(
    "surface_calendar_conflict",
    {
      title: "Ask about a time clash",
      description:
        "Calendar agent only. Ask the person once, in the Calendar channel, about a clash between events, task or reminder times and dates in Mail. Include move only for an event the person owns on a nohmi calendar with no attendees; a yes then moves it in the decision stack. The same clash is asked once and returns already_asked after that.",
      inputSchema: surfaceCalendarConflictSchema,
    },
    async (input) => apiResult(() => api.surfaceCalendarConflict(input)),
  );
  server.registerTool(
    "list_calendar_agent_events",
    {
      title: "List events the Calendar agent added",
      description:
        "Read the events the Calendar agent added from Mail, newest first, with where each time came from and whether it was undone. The same list the app shows with Undo.",
      inputSchema: z.object({}),
    },
    async () => apiResult(() => api.listCalendarAgentEvents()),
  );
  server.registerTool(
    "undo_calendar_agent_event",
    {
      title: "Undo an event the Calendar agent added",
      description:
        "Remove the unchanged private local event the Calendar agent added when the person says no to it. Repeating Undo is safe. If the event changed, has linked blocks or its original revision cannot be verified, leave it in place and ask the person to review it in Calendar.",
      inputSchema: z.object({ id: z.uuid() }),
    },
    async ({ id }) => apiResult(() => api.undoCalendarAgentEvent(id)),
  );
}
