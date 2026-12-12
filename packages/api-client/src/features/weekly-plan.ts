import { addLocalDays, localDateAt, localDateTimeToUtc, type Task } from "@personal-os/domain";
import type { PersonalOsApiClient } from "../client.js";

/** Seven future local mornings. Do calendar arithmetic before converting through DST. */
export function planningMornings(now: Date, zone: string) {
  const today = localDateAt(now, zone);
  const first = localDateTimeToUtc(today, 540, zone) <= now ? addLocalDays(today, 1) : today;
  const days = Array.from({ length: 7 }, (_, offset) =>
    localDateTimeToUtc(addLocalDays(first, offset), 540, zone),
  );
  const until = new Date(
    localDateTimeToUtc(addLocalDays(first, 7), 0, zone).getTime() - 1,
  ).toISOString();
  return { days, until };
}

/** Don't count inaccessible rows toward the page of actionable work. */
export async function readManualPlan(
  api: Pick<PersonalOsApiClient, "listTaskWorkspace">,
  until: string,
) {
  const tasks: Task[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.listTaskWorkspace({
      view: "all",
      kind: "task",
      status: "open",
      reserved: "none",
      sort: "auto",
      limit: 50,
      dueBefore: until,
      ...(cursor ? { cursor } : {}),
    });
    for (const item of page.items)
      if (item.kind === "task" && !item.readOnly) tasks.push(item.record);
    if (!page.nextCursor || page.nextCursor === cursor) break;
    cursor = page.nextCursor;
  } while (tasks.length < 50);
  return tasks;
}
