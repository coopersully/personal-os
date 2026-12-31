import { expect, it } from "vitest";
import { selectedPage, workspaceHome, workspacePages } from "./workspace-pages";

it("opens each workspace on the first page of its bar", () => {
  expect(workspaceHome("index")).toBe("/");
  expect(workspaceHome("mail")).toBe("/mail/overview");
  expect(workspaceHome("tasks")).toBe("/tasks");
  expect(workspaceHome("finances")).toBe("/finances");
  expect(workspaceHome("calendar")).toBe("/calendar");
});

it("keeps Mail to Overview, Inbox and Chat, and a link to one decision under Overview", () => {
  expect(workspacePages.mail.map((page) => page.label)).toEqual(["Overview", "Inbox", "Chat"]);
  expect(selectedPage("/mail/decisions")).toBe(selectedPage("/mail/overview"));
});
