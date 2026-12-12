import {
  parseTaskDestination,
  type TaskDestination,
  taskDestinationHref,
  taskEditorRoute,
} from "@personal-os/client-features/tasks";
import { expect, it } from "vitest";
import { authenticationDestination } from "../public-site/auth-navigation.js";

const id = "10000000-0000-4000-8000-000000000001";
const origin = "https://nohmi.example";
const signInReturn = (href: string) =>
  authenticationDestination(`?${new URLSearchParams({ next: href })}`);

it.each<TaskDestination>([
  { kind: "task", id, origin: { view: "today" } },
  { kind: "reminder", id, origin: { view: "tasks" } },
])("returns a signed-out %o task link to the same destination on this origin", (destination) => {
  for (const href of [
    taskDestinationHref(destination),
    `${taskEditorRoute(destination).pathname}?${new URLSearchParams(taskEditorRoute(destination).params)}`,
  ]) {
    const back = signInReturn(href);
    expect(new URL(back, origin).origin).toBe(origin);
    expect(parseTaskDestination(back)).toMatchObject({ status: "valid", destination });
  }
});

it("never returns a foreign task link after sign-in", () => {
  for (const next of [`//evil.example/tasks?task=${id}`, `https://evil.example/tasks?task=${id}`])
    expect(signInReturn(next)).toBe("/today");
});
