import { isRoutineActivity } from "./agent-overview.js";

describe("routine activity", () => {
  it.each([
    "mail.synced",
    "x_bookmarks.synced",
    "finance.plaid_synced",
    "connector.sync_requested",
    "finance.plaid_page_projected",
    "tasks.host.instructions_loaded",
    "finance.host_schedule.changed",
    "mail.maintenance_superseded",
    "activity.read",
    "finance.budget_baseline_qualified",
    "finance.budget_baseline_review_prepared",
    "finance.provider_item_backfilled",
    "calendar_event.updated_by_connector",
    "task.moved_with_list",
    "ritual.occurrence_expiry_changed",
  ])("folds %s", (action) => expect(isRoutineActivity(action)).toBe(true));

  it.each([
    "task.completed",
    "finance.transaction_categorized",
    "mail.thread.updated",
    "tasks.host.register",
    "calendar_event.created",
    "connector.disconnected",
    "finance.account_updated",
    "finance.goal.updated",
    "task.moved",
    "finance.review_resolved",
  ])("keeps %s in what changed", (action) => expect(isRoutineActivity(action)).toBe(false));
});
