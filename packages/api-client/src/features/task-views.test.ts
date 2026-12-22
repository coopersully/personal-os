import { expect, it, vi } from "vitest";
import { createGoalsApiClient } from "./goals.js";
import { createHabitsApiClient } from "./habits.js";
import { createTaskTemplatesApiClient } from "./task-templates.js";

const id = "11111111-1111-4111-8111-111111111111";
const target = "22222222-2222-4222-8222-222222222222";

it("sends habit operations to their own routes and unwraps the habit", async () => {
  const habit = { id };
  const request = vi.fn(async () => ({ habit, habits: [habit], suggestions: [] }));
  const api = createHabitsApiClient(request as never);
  await expect(api.listHabits()).resolves.toMatchObject({ habits: [habit] });
  await expect(api.updateHabit(id, { expectedRevision: 1, paused: true })).resolves.toBe(habit);
  await expect(
    api.checkInHabit(id, { entryId: target, date: "2026-12-22", value: true }),
  ).resolves.toBe(habit);
  await api.undoHabitSuggestion(id, "2026-12-21");
  expect(request.mock.calls.map(([path]: unknown[]) => path)).toEqual([
    "/v1/habits",
    `/v1/habits/${id}`,
    `/v1/habits/${id}/check-ins`,
    `/v1/habits/${id}/suggestion/undo`,
  ]);
});

it("links and unlinks a goal by kind and record", async () => {
  const goal = { id };
  const request = vi.fn(async () => ({ goal }));
  const api = createGoalsApiClient(request as never);
  const link = { kind: "project" as const, targetId: target };
  await expect(api.linkGoal(id, link)).resolves.toBe(goal);
  await expect(api.unlinkGoal(id, link)).resolves.toBe(goal);
  expect(request).toHaveBeenNthCalledWith(1, `/v1/goals/${id}/links`, {
    body: JSON.stringify(link),
    method: "POST",
  });
  expect(request).toHaveBeenNthCalledWith(2, `/v1/goals/${id}/links/project/${target}`, {
    method: "DELETE",
  });
});

it("saves, changes, uses and undoes a Project template", async () => {
  const [template, copy, undo] = [{ id }, { id: target }, { keptTasks: 1 }];
  const request = vi.fn(async () => ({ template, templates: [template], copy, undo }));
  const api = createTaskTemplatesApiClient(request as never);
  await expect(api.listTaskTemplates()).resolves.toEqual([template]);
  await expect(api.saveTaskTemplate({ id, projectId: target })).resolves.toBe(template);
  await expect(api.updateTaskTemplate(id, { expectedRevision: 1, name: "Trip" })).resolves.toBe(
    template,
  );
  await expect(
    api.copyTaskTemplate(id, { id: target, listId: id, name: "Trip", date: null }),
  ).resolves.toBe(copy);
  await expect(api.undoTaskTemplateCopy(target)).resolves.toBe(undo);
  expect(
    request.mock.calls.map(([path, init]: unknown[]) => [
      init && (init as RequestInit).method,
      path,
    ]),
  ).toEqual([
    [undefined, "/v1/task-templates"],
    ["POST", "/v1/task-templates"],
    ["PATCH", `/v1/task-templates/${id}`],
    ["POST", `/v1/task-templates/${id}/copies`],
    ["POST", `/v1/task-template-copies/${target}/undo`],
  ]);
});
