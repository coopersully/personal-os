import { expect, it } from "vitest";
import { detailScope, isExpoTaskRoute } from "./web-route";

const id = "10000000-0000-4000-8000-000000000001";
it.each([
  ["/tasks", ""],
  [
    "/tasks",
    `?view=all&when=today&filterList=${id}&filterProject=${id}&sort=deadline&group=deadline`,
  ],
  ["/reminders", "?q=weekly"],
  ["/reminders", "?when=today"],
  ["/tasks", "?view=completed&priority=high"],
  ["/tasks", `?list=${id}&task=${id}`],
  ["/tasks", `?project=${id}`],
  ["/tasks", "?view=lists&containerSort=name"],
  ["/tasks", "?view=projects&containerStatus=completed"],
  ["/tasks", "?archive=all&containerStatus=archived"],
  ["/tasks", "?dueAfter=2026-11-01T00%3A00%3A00Z&dueBefore=2026-11-05T00%3A00%3A00Z&group=date"],
  ["/tasks", "?view=all&details=notes,tags"],
  ["/tasks", `?from=today&task=${id}`],
  ["/tasks", `?from=today&reminder=${id}`],
  // Archived containers (taskDirectoryRecordPath, workspace search D-2) open read-only in Expo.
  ["/tasks", `?archive=list&list=${id}`],
  ["/tasks", `?list=${id}&archive=list`],
  ["/tasks", `?archive=project&project=${id}`],
  ["/tasks", `?archive=project&project=${id}&list=${id}`],
  ["/tasks", `?archive=list&list=${id}&task=${id}`],
  ["/tasks", `?archive=project&project=${id}&q=rent&priority=high&sort=title`],
])("opens supported desktop link %s%s in Expo", (path, search) =>
  expect(isExpoTaskRoute(path, search)).toBe(true),
);
it.each([
  ["/tasks", "?archive=list"],
  ["/tasks", "?view=all&when=history"],
  ["/tasks", "?view=all&when=today&when=upcoming"],
  ["/tasks", `?view=all&filterList=${id}&filterList=${id}`],
  ["/tasks", `?view=all&filterProject=${id}&filterProject=${id}`],
  ["/reminders", `?filterList=${id}`],
  ["/tasks", `?view=all&kind=reminder&filterProject=${id}`],
  ["/tasks", "?view=all&filterList=unknown"],
  ["/tasks", `?list=${id}&filterProject=${id}`],
  ["/tasks", "?archive=project"],
  ["/tasks", "?archive=other"],
  ["/tasks", `?archive=list&project=${id}`],
  ["/tasks", `?archive=list&list=${id}&project=${id}`],
  ["/tasks", `?archive=list&list=bad`],
  ["/tasks", `?archive=list&list=${id}&list=${id}`],
  ["/tasks", `?archive=list&list=${id}&view=all`],
  ["/tasks", `?archive=list&list=${id}&reminder=${id}`],
  ["/tasks", `?archive=list&list=${id}&containerSort=name`],
  ["/tasks", `?archive=project&project=${id}&from=today&task=${id}`],
  ["/reminders", `?archive=list&list=${id}`],
  ["/tasks", "?view=lists&containerStatus=unknown"],
  ["/tasks", "?archive=all&containerSort=unknown"],
  ["/tasks", "?view=all&details=notes,unknown"],
  ["/tasks/lists", "?containerSort=name"],
  ["/tasks", "?review=open"],
  ["/tasks", "?view=unrecognized"],
  ["/tasks", "?project=bad"],
  ["/tasks", "?sort=unknown"],
  ["/mail", ""],
  ["/tasks", "?from=today"],
  ["/tasks", `?from=mail&task=${id}`],
  ["/tasks", `?task=${id}&reminder=${id}`],
  ["/tasks", `?task=${id}&task=${id}`],
])("retains the existing renderer for %s%s", (path, search) =>
  expect(isExpoTaskRoute(path, search)).toBe(false),
);
it("canonicalizes reminder and legacy lifecycle links without converting a reminder or losing search", () => {
  const route = detailScope("/reminders", `?view=completed&q=pay&reminder=${id}`);
  expect(route.selected).toBe(id);
  expect(route.kind).toBe("reminder");
  expect(route.query).toMatchObject({
    kind: "reminder",
    query: "pay",
    view: "history",
    status: "completed",
  });
  expect(detailScope("/tasks", "?view=scheduled").query).toMatchObject({
    reserved: "scheduled",
    sort: "reserved",
    view: "all",
  });
});
it("selects the record through the shared destination contract", () => {
  expect(detailScope("/tasks", `?from=today&task=${id}`)).toMatchObject({
    selected: id,
    kind: "task",
  });
  expect(detailScope("/tasks", `?task=${id}&reminder=${id}`).selected).toBeNull();
  expect(detailScope("/tasks", "?view=all").selected).toBeNull();
});
it("scopes an archived container link to its container and record", () => {
  expect(detailScope("/tasks", `?archive=list&list=${id}&task=${id}`)).toMatchObject({
    archived: "list",
    directory: null,
    list: id,
    selected: id,
    kind: "task",
  });
  expect(detailScope("/tasks", `?archive=project&project=${id}`)).toMatchObject({
    archived: "project",
    project: id,
  });
  expect(detailScope("/tasks", "?archive=all")).toMatchObject({
    archived: null,
    directory: "archive",
  });
});
