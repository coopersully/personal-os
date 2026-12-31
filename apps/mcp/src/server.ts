import { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { type AccessScope, accessScopeSchema, localDayRange } from "@personal-os/domain";
import { registerPersonalOsContextTool, registerPersonalOsDiscovery } from "./discovery.js";
import { availableToolNames } from "./tool-catalog.js";
import { listedToolNames } from "./tool-listing.js";
import { shortenToolList } from "./tool-shortlist.js";
import { createPersonalOsToolSurface } from "./tool-surface.js";
import { registerActivityTools } from "./tools/activity.js";
import { registerAgentAccountTools } from "./tools/agent-account.js";
import { registerAssistantTools } from "./tools/assistant.js";
import { registerCalendarEventTools, registerCalendarListTools } from "./tools/calendar.js";
import { registerCalendarAgentTools } from "./tools/calendar-agent.js";
import { registerCalendarManagementTools } from "./tools/calendar-management.js";
import { registerCloudStorageTools } from "./tools/cloud-storage.js";
import { registerComputerTools } from "./tools/computers.js";
import { registerCustomAutomationTools } from "./tools/custom-automations.js";
import { registerFinanceAgentChatTools } from "./tools/finance-agent-chat.js";
import { registerFinanceAttentionTools } from "./tools/finance-attention.js";
import { registerFinanceReviewBacklogTools } from "./tools/finance-review-backlog.js";
import { registerFinanceTools } from "./tools/finances.js";
import { registerFinanceManagementTools } from "./tools/finances-management.js";
import { registerFinancePolicyManagementTools } from "./tools/finances-policy-management.js";
import { registerFinanceRepairTools } from "./tools/finances-repair.js";
import { registerFinanceStewardshipTools } from "./tools/finances-stewardship.js";
import { registerGuideTool } from "./tools/guide.js";
import { registerHabitTools } from "./tools/habits.js";
import { registerKnowledgeTools } from "./tools/knowledge.js";
import { registerMailTools } from "./tools/mail.js";
import { registerManagedMailTools } from "./tools/mail-managed.js";
import { registerMailManagementTools } from "./tools/mail-management.js";
import { registerMailStewardshipTools } from "./tools/mail-stewardship.js";
import { registerMoreTools } from "./tools/more-tools.js";
import { registerNoteTools } from "./tools/notes.js";
import { registerObservationTools } from "./tools/observations.js";
import { registerPersonalSettingsTools } from "./tools/personal-settings.js";
import { registerPlanningTools } from "./tools/planning.js";
import { registerReminderTools } from "./tools/reminders.js";
import { registerTaskWorkspaceTools } from "./tools/task-workspace.js";
import { registerTasksAgentTools } from "./tools/tasks-agent.js";
import { registerTextingTools } from "./tools/texting.js";
import { registerWorkspaceAgentTools } from "./tools/workspace-agents.js";
import { registerWorkspaceNotificationTools } from "./tools/workspace-notifications.js";
import { registerWorkspaceRecoveryTools } from "./tools/workspace-recovery.js";
import { registerWorkspaceSettingsTools } from "./tools/workspace-settings.js";
import { registerWorkspaceSourceTools } from "./tools/workspace-sources.js";
import { registerXBookmarkTools } from "./tools/x-bookmarks.js";

export type ServerOptions = {
  api: PersonalOsApiClient;
  appBaseUrl?: string;
  includeCompatibilityTools?: boolean;
  /** "everyday" lists the short menu and puts the rest one search away. "all", the default, lists everything. */
  listing?: "everyday" | "all";
  now?: () => Date;
  readOnly?: boolean;
  scopes?: ReadonlySet<AccessScope>;
  timeZone: string;
};

/** Thin composition root for Personal OS's feature-owned, scope-aware MCP surface. */
export function createPersonalOsMcpServer(options: ServerOptions): McpServer {
  const appBaseUrl = (options.appBaseUrl ?? "http://localhost").replace(/\/$/, "");
  const readOnly = options.readOnly ?? false;
  const includeCompatibility = options.includeCompatibilityTools ?? false;
  const scopes = options.scopes ?? new Set(accessScopeSchema.options);
  const listed = new Set<string>(listedToolNames(scopes, readOnly, includeCompatibility));
  const everyday = options.listing === "everyday" && listed.has("find_nohmi_tools");
  const server = new McpServer(
    {
      icons: [{ mimeType: "image/png", src: `${appBaseUrl}/icon-192.png` }],
      name: "nohmi",
      title: "nohmi",
      version: "0.1.0",
    },
    {
      maxToolInputElements: 10_000,
      instructions:
        "Call get_nohmi_context first; with memory access it includes the memory core. Inspect authoritative state before proposing changes, use preview tools before consequential commits, and verify mutations from returned state or activity. nohmi's API remains the authority for access and policy. When you are unsure how a part of nohmi works, open its page with read_nohmi_guide." +
        (everyday
          ? " Your list holds the everyday tools; find_nohmi_tools finds the rest, and any nohmi tool named in instructions but missing from your list runs through run_nohmi_read or run_nohmi_change."
          : ""),
    },
  );
  const more = everyday
    ? shortenToolList(server, listed, availableToolNames(scopes, readOnly, includeCompatibility))
    : undefined;
  const tools = createPersonalOsToolSurface(server, {
    appBaseUrl,
    includeCompatibility,
    readOnly,
    scopes,
  });
  const discovery = {
    api: options.api,
    appBaseUrl,
    includeCompatibility,
    listed: everyday ? listed : undefined,
    now: options.now ?? (() => new Date()),
    readOnly,
    scopes,
    timeZone: options.timeZone,
  };

  registerPersonalOsContextTool(tools, discovery);
  registerGuideTool(tools);
  if (more) registerMoreTools(tools, more, scopes, options.api);
  registerAgentAccountTools(tools, options.api);
  registerAssistantTools(tools, options.api);
  registerPlanningTools(tools, options.api);
  registerNoteTools(tools, options.api);
  registerKnowledgeTools(tools, options.api);
  registerCalendarListTools(tools, options.api);
  registerCalendarManagementTools(tools, options.api);
  registerCalendarEventTools(tools, options.api);
  registerCalendarAgentTools(tools, options.api);
  registerTasksAgentTools(tools, options.api);
  registerReminderTools(tools, options.api);
  registerObservationTools(tools, options.api);
  registerHabitTools(tools, options.api, options.timeZone);
  registerPersonalSettingsTools(tools, options.api);
  registerTaskWorkspaceTools(tools, options.api);
  registerMailTools(tools, options.api);
  registerMailStewardshipTools(tools, options.api);
  registerFinanceTools(tools, options.api);
  registerFinanceReviewBacklogTools(tools, options.api);
  registerFinanceAttentionTools(tools, options.api);
  registerFinanceAgentChatTools(tools, options.api);
  registerFinanceManagementTools(tools, options.api);
  registerFinanceRepairTools(tools, options.api);
  registerWorkspaceRecoveryTools(tools, options.api);
  registerWorkspaceNotificationTools(tools, options.api);
  registerWorkspaceSourceTools(tools, options.api);
  registerWorkspaceSettingsTools(tools, options.api);
  registerFinancePolicyManagementTools(tools, options.api);
  registerMailManagementTools(tools, options.api);
  registerManagedMailTools(tools, options.api);
  registerWorkspaceAgentTools(tools, options.api, scopes);
  registerComputerTools(tools, options.api);
  registerCustomAutomationTools(tools, options.api);
  registerFinanceStewardshipTools(tools, options.api);
  registerCloudStorageTools(tools, options.api);
  registerXBookmarkTools(tools, options.api);
  registerTextingTools(tools, options.api, options.timeZone);
  registerActivityTools(tools, options.api);

  registerCompatibilityResources(server, options, scopes);
  registerPersonalOsDiscovery(server, discovery);
  return server;
}

/** Keep the original URIs readable while clients migrate to nohmi resource templates. */
function registerCompatibilityResources(
  server: McpServer,
  options: ServerOptions,
  scopes: ReadonlySet<AccessScope>,
): void {
  const canReadCalendar = scopes.has("calendar:read");
  const canReadReminders = scopes.has("reminders:read");
  if (canReadCalendar || canReadReminders)
    server.registerResource(
      "today-agenda",
      "personal-os://agenda/today",
      {
        description: "Today's reminders and unified calendar events in the configured time zone.",
        mimeType: "application/json",
        title: "Today's agenda",
      },
      async (uri) => {
        const range = localDayRange(options.now?.() ?? new Date(), options.timeZone);
        const [events, reminders] = await Promise.all([
          canReadCalendar ? options.api.listEvents(range) : Promise.resolve([]),
          canReadReminders
            ? options.api.listReminders({ completed: false, dueBefore: range.to })
            : Promise.resolve({ items: [] }),
        ]);
        return {
          contents: [
            {
              mimeType: "application/json",
              text: JSON.stringify({ ...range, events, reminders: reminders.items }, null, 2),
              uri: uri.href,
            },
          ],
        };
      },
    );

  if (scopes.has("automations:read"))
    server.registerResource(
      "daily-brief",
      "personal-os://brief/daily",
      {
        description:
          "A time-aware daily brief generated from the user's unified calendar and reminders.",
        mimeType: "application/json",
        title: "Daily brief",
      },
      async (uri) => ({
        contents: [
          {
            mimeType: "application/json",
            text: JSON.stringify(await options.api.getDailyBrief(), null, 2),
            uri: uri.href,
          },
        ],
      }),
    );
}
