import { workspaceSettingsChangedEvent } from "@personal-os/client-features/query";
import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { followWorkspaceSettingsChanges } from "./settings-changes.web";

it("marks only the changed workspace's settings stale when the other renderer saves them", () => {
  const client = new QueryClient();
  const calendar = ["settings", "owner-a", 1, "workspace-calendar"];
  const tasks = ["settings", "owner-a", 1, "workspace-tasks"];
  client.setQueryData(calendar, { preferences: { showWeekends: true } });
  client.setQueryData(tasks, { preferences: {} });
  const target = new EventTarget();
  const stop = followWorkspaceSettingsChanges(client, target);
  target.dispatchEvent(new CustomEvent(workspaceSettingsChangedEvent, { detail: "calendar" }));
  expect(client.getQueryState(calendar)?.isInvalidated).toBe(false);
  target.dispatchEvent(
    new CustomEvent(workspaceSettingsChangedEvent, { detail: { workspace: "calendar" } }),
  );
  expect(client.getQueryState(calendar)?.isInvalidated).toBe(true);
  expect(client.getQueryState(tasks)?.isInvalidated).toBe(false);
  stop();
  target.dispatchEvent(
    new CustomEvent(workspaceSettingsChangedEvent, { detail: { workspace: "tasks" } }),
  );
  expect(client.getQueryState(tasks)?.isInvalidated).toBe(false);
});
