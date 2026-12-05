import { expect, it } from "vitest";
import { detailScope, isExpoTaskRoute } from "./web-route";

const id = "10000000-0000-4000-8000-000000000001";
it.each([
  ["/tasks", ""],
  ["/reminders", "?q=weekly"],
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
])("opens supported desktop link %s%s in Expo", (path, search) =>
  expect(isExpoTaskRoute(path, search)).toBe(true));
it.each([
  ["/tasks", "?archive=list"],
  ["/tasks", "?archive=project"],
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
  expect(isExpoTaskRoute(path, search)).toBe(false));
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
