import { expect, it } from "vitest";
import { managerWorkspaceLink } from "./workspace-link.js";

it("opens only a known workspace from a trailing manager link", () => {
  expect(managerWorkspaceLink("Here are your tasks.\n[[workspace:tasks]]")).toEqual({
    body: "Here are your tasks.",
    destination: { title: "Tasks", path: "/tasks" },
  });
  for (const text of [
    "[[workspace:https://example.org]]",
    "[[workspace:tasks?delete=1]]",
    "[[workspace:tasks]] inside an example",
  ])
    expect(managerWorkspaceLink(text)).toEqual({ body: text, destination: null });
});
