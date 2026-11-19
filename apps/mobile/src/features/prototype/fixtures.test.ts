import { createApiClient } from "@personal-os/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));

import { fixtureFetch } from "./fixtures";

beforeEach(() => {
  vi.stubGlobal("location", {
    pathname: "/prototype",
    search: "",
    origin: "http://localhost:8097",
  });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn() });
});
const api = createApiClient({ baseUrl: "http://prototype.test", fetch: fixtureFetch });
describe("prototype API contracts", () => {
  it.each([
    ["Finance accounts", () => api.listFinanceAccounts()],
    ["Finance onboarding", () => api.getFinanceOnboarding()],
    ["Finance profile", () => api.getFinancialProfile()],
    ["Budget", () => api.getFinanceBudget()],
    ["Finance review", () => api.getFinanceReviewQueue()],
    ["Connected agents", () => api.listAgentAccounts()],
    ["Connections", () => api.listConnectors()],
    ["Calendars", () => api.listCalendars()],
    ["Mail rules", () => api.listMailRules()],
    ["Goals", () => api.listGoals()],
    ["Motives", () => api.listMotives()],
    ["Task lists", () => api.listTaskLists()],
    ["Task projects", () => api.listTaskProjects()],
    ["Ritual definitions", () => api.listRituals()],
  ])("loads %s through the real client", async (_name, read) => {
    expect(await (read as () => Promise<unknown>)()).toBeDefined();
  });
  it("rejects unknown fixture requests instead of sending them to the network", async () => {
    expect((await fixtureFetch("http://prototype.test/v1/unknown")).status).toBe(501);
  });
  it("keeps authentication available while previewing a data failure", async () => {
    vi.stubGlobal("location", { search: "?fixtureState=error", pathname: "/tasks" });
    expect((await fixtureFetch("http://prototype.test/v1/me")).status).toBe(200);
    expect((await fixtureFetch("http://prototype.test/v1/task-workspace")).status).toBe(503);
  });
});

it("uses the canonical Tasks workspace response contract", async () => {
  const { taskWorkspacePageSchema } = await import("@personal-os/domain");
  const response = await fixtureFetch("http://prototype.test/v1/task-workspace");
  expect(taskWorkspacePageSchema.safeParse(await response.json()).success).toBe(true);
});

it("provides the full user contract needed by Profile and invitation screens", async () => {
  const { userSchema } = await import("@personal-os/domain");
  expect(userSchema.safeParse(await api.getMe()).success).toBe(true);
});

it("edits and completes long-list tasks with real revision checks", async () => {
  vi.stubGlobal("location", { search: "?taskFixture=long-list", pathname: "/tasks" });
  const path = "http://prototype.test/v1/tasks/12345678-1234-4234-8234-000000000026";
  const initial = await (await fixtureFetch(path)).json();
  const edited = await (
    await fixtureFetch(path, {
      method: "PATCH",
      body: JSON.stringify({ expectedRevision: initial.task.revision, title: "Last visible task" }),
    })
  ).json();
  expect(edited.task.title).toBe("Last visible task");
  expect(
    (
      await fixtureFetch(path, {
        method: "PATCH",
        body: JSON.stringify({ expectedRevision: initial.task.revision, title: "Stale" }),
      })
    ).status,
  ).toBe(409);
  const completed = await (
    await fixtureFetch(`${path}/complete`, {
      method: "POST",
      body: JSON.stringify({ expectedRevision: edited.task.revision }),
    })
  ).json();
  expect(completed.task.lifecycle).toBe("completed");
  expect(completed.task.completedAt).toBeTruthy();
  const trashed = await (await fixtureFetch(`${path}/trash`, { method: "POST" })).json();
  expect(trashed.task.deletedAt).toBeTruthy();
  const restored = await (await fixtureFetch(`${path}/restore`, { method: "POST" })).json();
  expect(restored.task.deletedAt).toBeNull();
  expect(restored.task.lifecycle).toBe("completed");
});
