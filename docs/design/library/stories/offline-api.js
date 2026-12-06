import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import finance from "./finance-fixtures.json";
import mail from "./mail-fixtures.json";

const settings = new Map();
const drafts = new Map([[mail.draft.id, mail.draft]]);
const categories = [...finance.categories];
const buckets = [];
const events = [];
export const previewEvents = () => [...events];
const record = (input) => ({
  ...input,
  id: crypto.randomUUID(),
  updatedAt: new Date().toISOString(),
  version: 1,
});
const handlers = {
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
  listCalendars: async () => [{ id: "studio", name: "Studio", isWritable: true }],
  async createEvent(input) {
    const event = record(input);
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
