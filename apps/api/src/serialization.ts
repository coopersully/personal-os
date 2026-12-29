import type {
  attentionItems,
  calendarEvents,
  calendars,
  mailboxes,
  mailThreads,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import type {
  AttentionItem,
  Calendar,
  CalendarEvent,
  CalendarEventBlock,
  Mailbox,
  MailThread,
  Reminder,
  Task,
  TaskList,
  TaskProject,
  User,
} from "@personal-os/domain";
import { repairCalendarAllDayRange } from "./calendar/all-day-repair.js";

type UserRow = typeof users.$inferSelect;
type AttentionItemRow = typeof attentionItems.$inferSelect;
type ReminderRow = typeof reminders.$inferSelect;
type TaskListRow = typeof taskLists.$inferSelect;
type TaskProjectRow = typeof taskProjects.$inferSelect;
type CalendarEventRow = typeof calendarEvents.$inferSelect;
type CalendarRow = typeof calendars.$inferSelect;
type MailboxRow = typeof mailboxes.$inferSelect;
type MailThreadRow = typeof mailThreads.$inferSelect;

export function serializeUser(row: UserRow): User {
  return {
    accentColor: row.accentColor,
    createdAt: row.createdAt.toISOString(),
    displayName: row.displayName,
    email: row.email,
    emailVerified: row.emailVerifiedAt !== null,
    id: row.id,
    setup: {
      completedAt: row.setupCompletedAt?.toISOString() ?? null,
      currentStep: row.setupCurrentStep,
      dismissedAt: row.setupDismissedAt?.toISOString() ?? null,
      selectedWorkspaces: row.setupSelectedWorkspaces,
      startedAt: row.setupStartedAt?.toISOString() ?? null,
      status: row.setupStatus,
    },
    theme: row.theme,
    planningTimezone: row.planningTimezone,
    homeLocation: row.homeLocation,
    workdayEndMinute: row.workdayEndMinute,
    workdayStartMinute: row.workdayStartMinute,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeAttentionItem(row: AttentionItemRow): AttentionItem {
  return {
    createdAt: row.createdAt.toISOString(),
    domain: row.domain,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    id: row.id,
    importance: row.importance,
    kind: row.kind,
    occursAt: row.occursAt?.toISOString() ?? null,
    relatedEntityId: row.relatedEntityId,
    relatedEntityType: row.relatedEntityType,
    source: row.source,
    status: row.status,
    summary: row.summary,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}

export function serializeReminder(row: ReminderRow): Reminder {
  return {
    activeReminder: row.activeReminder,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    dueAt: row.dueAt?.toISOString() ?? null,
    id: row.id,
    notes: row.notes,
    priority: row.priority,
    source: {
      accountId: null,
      provider: "local",
      remoteId: row.id,
      revision: row.updatedAt.toISOString(),
      sourceType: "reminder",
    },
    timezone: row.timezone,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** A private reservation must not supply the display zone for another person's card. */
export function taskTimezoneForViewer(
  row: Pick<ReminderRow, "assigneeUserId" | "userId" | "dueAt" | "timezone">,
  viewerId: string,
) {
  return row.dueAt || (row.assigneeUserId ?? row.userId) === viewerId ? row.timezone : null;
}

/** The assignee plans shared work. An unassigned Task stays with its owner. */
export function taskTimingForViewer(
  row: ReminderRow,
  viewerId: string,
): Pick<Task, "scheduledAt" | "legacyStatus" | "timezone" | "workDay"> {
  const planner = (row.assigneeUserId ?? row.userId) === viewerId;
  const scheduledAt = planner ? row.scheduledAt : null;
  return {
    timezone: taskTimezoneForViewer(row, viewerId),
    legacyStatus: row.status === "scheduled" && !scheduledAt ? "inbox" : row.status,
    scheduledAt: scheduledAt?.toISOString() ?? null,
    workDay: planner ? row.taskWorkDay : null,
  };
}

export function serializeTask(row: ReminderRow, viewerId: string): Task {
  if (row.taskLifecycle === null || row.taskListId === null || row.taskRevision === null) {
    throw new Error("Cannot serialize a Task without canonical lifecycle, List, and revision.");
  }
  return {
    activeReminder: row.activeReminder,
    assigneeUserId: row.assigneeUserId,
    cancelledAt: row.taskCancelledAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    completedByUserId: row.completedByUserId,
    createdAt: row.createdAt.toISOString(),
    createdByUserId: row.createdByUserId,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    dueAt: row.dueAt?.toISOString() ?? null,
    estimateMinutes: row.estimateMinutes,
    id: row.id,
    ...taskTimingForViewer(row, viewerId),
    lifecycle: row.taskLifecycle,
    listId: row.taskListId,
    notes: row.notes,
    occurrenceDate: row.taskOccurrenceDate,
    occurrenceEdited: row.taskSeriesContent !== null,
    ...(row.taskRecurrence &&
    row.dueAt &&
    (!row.taskDeadlineIntent || row.taskDeadlineIntent.inferred)
      ? { deadlineNeedsReview: true }
      : {}),
    priority: row.priority,
    projectId: row.taskProjectId,
    recurrence: row.taskRecurrence ?? null,
    revision: row.taskRevision,
    seriesId: row.taskSeriesId ?? (row.taskRecurrence ? row.id : null),
    source: {
      accountId: null,
      provider: "local",
      remoteId: row.id,
      revision: String(row.taskRevision),
      sourceType: "task",
    },
    tags: row.tags,
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
    why: row.taskWhy,
  };
}

export function serializeTaskList(row: TaskListRow): TaskList {
  return {
    archivedAt: row.archivedAt?.toISOString() ?? null,
    availability: row.availability,
    color: row.color,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    description: row.description,
    icon: row.icon,
    id: row.id,
    kind: row.kind,
    name: row.name,
    revision: row.revision,
    source: {
      accountId: null,
      provider: "local",
      remoteId: row.id,
      revision: String(row.revision),
      sourceType: "task_list",
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeTaskProject(row: TaskProjectRow): TaskProject {
  return {
    archivedAt: row.archivedAt?.toISOString() ?? null,
    availability: row.availability,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    id: row.id,
    lifecycle: row.lifecycle,
    listId: row.listId,
    name: row.name,
    notes: row.notes,
    revision: row.revision,
    source: {
      accountId: null,
      provider: "local",
      remoteId: row.id,
      revision: String(row.revision),
      sourceType: "task_project",
    },
    targetDate: row.targetDate,
    updatedAt: row.updatedAt.toISOString(),
    why: row.why,
  };
}

export function serializeCalendar(row: CalendarRow): Calendar {
  return {
    accountId: row.accountId,
    color: row.color,
    id: row.id,
    isPrimary: row.isPrimary,
    isSelected: row.isSelected,
    isWritable: row.isWritable,
    lastSyncedAt: row.lastSyncedAt?.toISOString() ?? null,
    name: row.name,
    provider: row.provider,
    timezone: row.timezone,
  };
}

/** An invitation service signs its titles, as in "Rooftop party | Partiful"; the name is enough. */
function eventTitle(row: CalendarEventRow): string {
  if (row.provider === "local") return row.title;
  return row.title.replace(/\s*\|\s*(?:Partiful|Luma)\s*$/i, "").trim() || row.title;
}

export function serializeEvent(
  row: CalendarEventRow,
  blocks: CalendarEventBlock[] = [],
  accountId: string | null = null,
  sourceCalendarIds: string[] = [row.calendarId],
): CalendarEvent {
  const range = repairCalendarAllDayRange(row);
  return {
    allDay: row.allDay,
    attendees: row.attendees,
    blockMode: row.blockMode,
    blocks,
    blockSourceEventId: row.blockSourceEventId,
    calendarId: row.calendarId,
    conferenceStatus: calendarConferenceStatus(row),
    conferenceUrl: row.conferenceUrl,
    createdAt: row.createdAt.toISOString(),
    endsAt: range.endsAt.toISOString(),
    eventType: row.eventType,
    id: row.id,
    location: row.location,
    notes: row.notes,
    url: row.url,
    provider: row.provider,
    recurrence: row.recurrence,
    reminders: row.reminders,
    remoteEventId: row.remoteEventId,
    source: {
      accountId,
      provider: row.provider,
      remoteId: row.remoteEventId ?? (row.provider === "local" ? row.id : null),
      revision: row.remoteEtag ?? row.updatedAt.toISOString(),
      sourceType: "calendar_event",
    },
    sourceCalendarIds,
    startsAt: range.startsAt.toISOString(),
    status: row.status,
    transparency: row.transparency,
    timezone: row.timezone,
    title: eventTitle(row),
    updatedAt: row.updatedAt.toISOString(),
    visibility: row.visibility,
  };
}

function calendarConferenceStatus(row: CalendarEventRow): "failure" | "pending" | "success" | null {
  if (row.conferenceUrl) return "success";
  const conferenceData = row.raw?.conferenceData;
  if (!conferenceData || typeof conferenceData !== "object") return null;
  const createRequest = (conferenceData as Record<string, unknown>).createRequest;
  if (!createRequest || typeof createRequest !== "object") return null;
  const status = (createRequest as Record<string, unknown>).status;
  if (!status || typeof status !== "object") return null;
  const statusCode = (status as Record<string, unknown>).statusCode;
  return statusCode === "failure" || statusCode === "pending" || statusCode === "success"
    ? statusCode
    : null;
}

export function serializeMailbox(row: MailboxRow): Mailbox {
  return {
    accountId: row.accountId,
    id: row.id,
    name: row.name,
    provider: row.provider,
    role: row.role,
    totalCount: row.totalCount,
    unreadCount: row.unreadCount,
  };
}

export function serializeMailThread(
  row: MailThreadRow,
  mailboxIds: Map<string, string>,
): MailThread {
  return {
    accountId: row.accountId,
    bodyText: row.bodyText,
    ...(row.agentDiscussedAt && { agentDiscussedAt: row.agentDiscussedAt.toISOString() }),
    from: row.from,
    id: row.id,
    mailboxIds: row.remoteMailboxIds.flatMap((remoteId) => {
      const id = mailboxIds.get(`${row.accountId}:${remoteId}`);
      return id ? [id] : [];
    }),
    messageCount: row.messageCount,
    provider: row.provider,
    receivedAt: row.receivedAt.toISOString(),
    remoteThreadId: row.remoteThreadId,
    snippet: row.snippet,
    starred: row.starred,
    subject: row.subject,
    to: row.to,
    unread: row.unread,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function auditSnapshot(value: object | null): Record<string, unknown> | null {
  return value === null
    ? null
    : (redactAuditValue(JSON.parse(JSON.stringify(value))) as Record<string, unknown>);
}

type DomainProfileAuditValue = {
  categories: unknown[];
  domain: string;
  instructions: unknown[];
  preferences: Record<string, unknown>;
  sourceContexts: unknown[];
  status: string;
  version: number;
};

type AttentionItemAuditValue = {
  domain: string;
  importance: string;
  kind: string;
  relatedEntityType: string | null;
  status: string;
  version: number;
};

type MailRuleAuditValue = {
  actions: Array<{ type: string }> | null;
  condition: { field: string; operator: string } | null;
  enabled: boolean;
  legacyAction: string;
  policy: string;
  sourceAccountIds: string[];
  version: number;
};

const domainProfileMutableFields = [
  "categories",
  "instructions",
  "objective",
  "preferences",
  "sourceContexts",
  "status",
  "summary",
] as const;

/**
 * Return only accountability metadata for shared profile audit records.
 * Domain profile content requires its domain read scope and must not leak to
 * principals that can read the audit log alone.
 */
export function auditDomainProfileMetadata(
  value: DomainProfileAuditValue | null,
  changedFields: string[],
): Record<string, unknown> | null {
  if (!value) return null;
  return {
    categoryCount: value.categories.length,
    changedFields,
    domain: value.domain,
    instructionCount: value.instructions.length,
    preferenceCount: Object.keys(value.preferences).length,
    sourceCount: value.sourceContexts.length,
    status: value.status,
    version: value.version,
  };
}

export function domainProfileChangedFields(before: object | null, after: object): string[] {
  const beforeRecord = before as Record<string, unknown> | null;
  const afterRecord = after as Record<string, unknown>;
  return domainProfileMutableFields.filter(
    (field) => JSON.stringify(beforeRecord?.[field]) !== JSON.stringify(afterRecord[field]),
  );
}

const mailRuleMutableFields = [
  "actions",
  "condition",
  "confidenceThreshold",
  "description",
  "enabled",
  "name",
  "policy",
  "profileId",
  "sourceAccountIds",
] as const;

export function mailRuleChangedFields(before: object | null, after: object): string[] {
  const beforeRecord = before as Record<string, unknown> | null;
  const afterRecord = after as Record<string, unknown>;
  return mailRuleMutableFields.filter(
    (field) => JSON.stringify(beforeRecord?.[field]) !== JSON.stringify(afterRecord[field]),
  );
}

/** Mail rule content and source topology require mail:read; audits expose metadata only. */
export function auditMailRuleMetadata(
  value: MailRuleAuditValue | null,
  changedFields: string[],
): Record<string, unknown> | null {
  if (!value) return null;
  const actionTypes = value.actions?.map((action) => action.type) ?? [value.legacyAction];
  return {
    actionCount: actionTypes.length,
    actionTypes: [...new Set(actionTypes)].sort(),
    changedFields,
    conditionField: value.condition?.field ?? "any",
    conditionOperator: value.condition?.operator ?? "contains",
    enabled: value.enabled,
    policy: value.policy,
    sourceCount: value.sourceAccountIds.length,
    version: value.version,
  };
}

/**
 * Attention audit records deliberately omit titles, summaries, entity IDs,
 * source references, remote IDs, and timing details.
 */
export function auditAttentionItemMetadata(
  value: AttentionItemAuditValue | null,
): Record<string, unknown> | null {
  if (!value) return null;
  return {
    domain: value.domain,
    importance: value.importance,
    kind: value.kind,
    relatedEntityType: value.relatedEntityType,
    status: value.status,
    version: value.version,
  };
}

const sensitiveAuditFields = new Set([
  "accessToken",
  "appSpecificPassword",
  "amount",
  "balance",
  "bodyText",
  "conferenceUrl",
  "content",
  "description",
  "detail",
  "email",
  "encryptedCredentials",
  "from",
  "location",
  "merchant",
  "name",
  "notes",
  "url",
  "passwordHash",
  "raw",
  "refreshToken",
  "snippet",
  "subject",
  "summary",
  "title",
  "to",
  "tokenHash",
  "why",
]);

function redactAuditValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAuditValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, nested]) => [
      key,
      sensitiveAuditFields.has(key) ? "[redacted]" : redactAuditValue(nested),
    ]),
  );
}
