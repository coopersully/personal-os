import { taskWorkspaceQuerySchema } from "@personal-os/domain";
import type { createTaskWorkspaceService } from "./workspace-service.js";

/** More than this many due in one hour is one alert about "Tasks" anyway. */
const MOST_AT_ONCE = 100;

/** A person's open tasks and reminders whose time came in between, as the Tasks lists show them. */
export function createDueTasks(
  workspace: Pick<ReturnType<typeof createTaskWorkspaceService>, "list">,
) {
  return async (userId: string, after: Date, until: Date) => {
    const { items } = await workspace.list(
      userId,
      taskWorkspaceQuerySchema.parse({
        view: "all",
        status: "open",
        due: "dated",
        dueAfter: after.toISOString(),
        dueBefore: until.toISOString(),
        sort: "date",
        limit: MOST_AT_ONCE,
      }),
    );
    return items.flatMap(({ readOnly, record }) =>
      readOnly || !record.dueAt ? [] : [{ id: record.id, dueAt: record.dueAt }],
    );
  };
}
