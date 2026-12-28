import { afterEach, expect, it } from "vitest";
import { isOffScreen, setOnScreen } from "./on-screen";

afterEach(() => setOnScreen(null));

it("knows which reads belong to a workspace that isn't open", () => {
  setOnScreen("mail");
  expect(isOffScreen(["tasks", "lists"])).toBe(true);
  expect(isOffScreen(["mail", "owner", "glance"])).toBe(false);
  expect(isOffScreen(["friends"])).toBe(false);
});

it("counts the tasks drawn on Calendar as Calendar's", () => {
  setOnScreen("calendar");
  expect(isOffScreen(["tasks", "calendar", "owner"])).toBe(false);
  expect(isOffScreen(["tasks", "lists"])).toBe(true);
  setOnScreen("tasks");
  expect(isOffScreen(["tasks", "calendar", "owner"])).toBe(true);
});

it("holds nothing back while a page above the workspaces is open", () => {
  expect(isOffScreen(["tasks", "lists"])).toBe(false);
});
