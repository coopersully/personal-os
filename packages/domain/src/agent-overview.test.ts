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
  ])("folds %s", (action) => expect(isRoutineActivity(action)).toBe(true));

  it.each([
    "task.completed",
    "finance.transaction_categorized",
    "mail.thread.updated",
    "tasks.host.register",
    "calendar_event.created",
    "connector.disconnected",
  ])("keeps %s in what changed", (action) => expect(isRoutineActivity(action)).toBe(false));
});
