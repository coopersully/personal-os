import { previewSpending } from "./preview-spending";
import { taskApi } from "./task-fixtures";
import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import finance from "./finance-fixtures.json";
import mail from "./mail-fixtures.json";

const settings = new Map();
const drafts = new Map([[mail.draft.id, mail.draft]]);
const categories = [...finance.categories];
const buckets = [];
export const studioCalendar = {
  id: "studio",
  accountId: mail.thread.accountId,
  name: "Studio",
  provider: "google",
  isSelected: true,
  isWritable: true,
  color: "#696e64",
};
const hour = new Date();
hour.setUTCMinutes(0, 0, 0);
hour.setUTCHours(Math.min(hour.getUTCHours(), 21));
const eventTime = (offset) => new Date(hour.getTime() + offset * 3600000).toISOString();
const events = ["Studio session", "Walk home"].map((title, i) => ({
  id: "event-" + i,
  title,
  calendarId: "studio",
  startsAt: eventTime(i),
  endsAt: eventTime(i + 1),
  provider: "local",
  timezone: "UTC",
  allDay: false,
  attendees: [],
  blocks: [],
  links: [],
  visibility: "default",
}));
const account = {
  ...mail.account,
  id: mail.thread.accountId,
  accountId: mail.thread.accountId,
  mailEnabled: true,
  calendarEnabled: true,
};
const threads = [
  { ...mail.thread, mailboxIds: ["inbox"] },
  {
    ...mail.thread,
    id: "paper",
    subject: "Paper order",
    snippet: "Your order arrives on Friday.",
    bodyText: "Your order arrives on Friday.",
    mailboxIds: ["inbox"],
    messageCount: 1,
  },
];

const record = (input) => ({
  ...input,
  id: crypto.randomUUID(),
  updatedAt: new Date().toISOString(),
  version: 1,
});
const handlers = {
  ...taskApi,
  listConnectors: async () => [account],
  listMailboxes: async () => [{ id: "inbox", name: "Inbox", role: "inbox", accountId: account.id }],
  getMailSetupContext: async () => ({ accounts: [account] }),
  listMailThreads: async (query = {}) =>
    threads.filter(
      (thread) =>
        (!query.mailboxRole || thread.mailboxIds.includes(query.mailboxRole)) &&
        (!query.mailboxId || thread.mailboxIds.includes(query.mailboxId)) &&
        (!query.snoozed || thread.snoozedUntil) &&
        (!query.query ||
          (thread.subject + thread.snippet).toLowerCase().includes(query.query.toLowerCase())) &&
        (!query.starred || thread.starred) &&
        (!query.unread || thread.unread),
    ),
  listMailMessages: async (id) => (id === mail.thread.id ? mail.messages : []),
  async updateMailThread(id, fields) {
    return Object.assign(
      threads.find((thread) => thread.id === id),
      fields,
    );
  },
  listEvents: async ({ from, to }) =>
    events.filter(
      (event) =>
        Date.parse(event.startsAt) < Date.parse(to) && Date.parse(event.endsAt) > Date.parse(from),
    ),
  async updateEvent(id, fields) {
    return Object.assign(
      events.find((event) => event.id === id),
      fields,
    );
  },
  getFinanceSpending: async (query) => previewSpending(query),
  getWorkspaceSettings: async (workspace) =>
    settings.get(workspace) ?? {
      workspace,
      preferences: getDefaultWorkspacePreferences(workspace),
      revision: 1,
    },
  async updateWorkspaceSettings(workspace, input) {
    const current = await handlers.getWorkspaceSettings(workspace);
    const next = {
      ...current,
      preferences: { ...current.preferences, ...input.preferences },
      revision: current.revision + 1,
    };
    settings.set(workspace, next);
    return next;
  },
  listMailDrafts: async () => [...drafts.values()],
  async createMailDraft(input) {
    const draft = record(input);
    drafts.set(draft.id, draft);
    return draft;
  },
  async updateMailDraft(id, input) {
    const draft = { ...drafts.get(id), ...input, id, version: (drafts.get(id)?.version ?? 0) + 1 };
    drafts.set(id, draft);
    return draft;
  },
  getMailThreadStewardship: async () => mail.stewardship,
  listCalendars: async () => [studioCalendar],
  async createEvent(input) {
    const event = record({ blocks: [], attendees: [], links: [], ...input });
    events.push(event);
    return event;
  },
  searchWeatherLocations: async (query) =>
    [
      {
        id: "studio",
        label: "Studio, New York",
        name: "Studio",
        displayName: "Studio, New York",
        latitude: 40.73,
        longitude: -73.99,
        timezone: "America/New_York",
      },
    ].filter((v) => v.displayName.toLowerCase().includes(query.toLowerCase())),
  listFinanceCategories: async () => categories,
  async createFinanceCategory(input) {
    const category = record(input);
    categories.push(category);
    return category;
  },
  listFinanceBudgetBuckets: async () => ({ taxonomy: { buckets, categories } }),
  async createFinanceBudgetBucket(input) {
    const bucket = record({ ...input, categories: [] });
    buckets.push(bucket);
    return bucket;
  },
  async updateFinanceBudgetBucket(id, input) {
    const bucket = buckets.find((row) => row.id === id);
    if (!bucket) throw Error("Choose a bucket.");
    Object.assign(bucket, {
      description: input.description,
      categories: input.categoryIds,
      version: bucket.version + 1,
    });
    return bucket;
  },
  getFinancePeriodReview: async () => finance.review,
};
export const api = new Proxy(handlers, {
  get(target, key) {
    return (
      target[key] ??
      (async () => {
        throw new Error("This action needs a connected workspace.");
      })
    );
  },
});
export const errorMessage = (error) => (error instanceof Error ? error.message : "Try again.");
export const isUnauthorized = () => false;
