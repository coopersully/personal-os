import { expect, it, vi } from "vitest";
import { createApiClient } from "./client.js";

const id = "74c52b2f-18a2-4c3e-8752-67054a9bce38";
const date = "2026-11-22";
function transport() {
  const receipt = { id };
  const calls: unknown[] = [];
  const client = createApiClient({
    baseUrl: "https://local.test/",
    fetch: async (url, init) => {
      calls.push([
        String(url).replace("https://local.test", ""),
        init?.method ?? "GET",
        init?.body ? JSON.parse(String(init.body)) : undefined,
        init?.cache,
      ]);
      return Response.json(receipt);
    },
  });
  return {
    client,
    check: async (
      operation: Promise<unknown>,
      path: string,
      method = "GET",
      body?: unknown,
      cache?: string,
    ) => {
      expect(await operation).toEqual(receipt);
      expect(calls.splice(0)).toEqual([[path, method, body, cache]]);
    },
  };
}
it("binds Today and weekly reads, publications, preferences and carry-forwards to their canonical HTTP contracts", async () => {
  const { client: c, check } = transport();
  const stamp = { date, revision: 4 };
  const publish = {
    ...stamp,
    reason: "morning" as const,
    cards: ["tasks" as const],
    summaries: { tasks: "Three due" },
  };
  await check(c.getTodayDashboard(), "/v1/today/dashboard");
  await check(c.publishTodayDashboard(publish), "/v1/today/dashboard", "PUT", publish);
  await check(
    c.updateMorningTime({ ...stamp, morningHour: 7 }),
    "/v1/today/morning-time",
    "PATCH",
    { ...stamp, morningHour: 7 },
  );
  const pref = { ...stamp, card: "weather" as const, action: "pin" as const };
  await check(c.updateTodayPreference(pref), "/v1/today/preferences", "PATCH", pref);
  await check(
    c.updateTodayPreference({ ...stamp, weeklyReviewEnabled: false }),
    "/v1/today/preferences",
    "PATCH",
    { ...stamp, weeklyReviewEnabled: false },
  );
  const weekly = "/v1/today/weekly-review";
  await check(c.getWeeklyReview(), weekly);
  await check(c.getWeeklyReview(date), `${weekly}?periodStart=${date}`);
  await check(c.saveWeeklyReview(), weekly, "POST");
  await check(c.saveWeeklyReview("tasks"), `${weekly}/tasks`, "POST");
  await check(c.acceptWeeklyFollowUp(date, "reminders"), `${weekly}/carry-forward`, "POST", {
    periodStart: date,
    kind: "reminders",
  });
});
it("keeps specialist claims and decision answers attached to their original workspace and revision", async () => {
  const { client: c, check } = transport();
  const requests = "/v1/today/specialists/tasks/requests";
  await check(c.listSpecialistRequests("tasks"), requests);
  await check(c.askSpecialist("tasks", id, "Find overdue work"), requests, "POST", {
    id,
    prompt: "Find overdue work",
  });
  await check(c.claimSpecialistRequest("tasks", id), `${requests}/${id}/claim`, "POST");
  await check(
    c.answerSpecialistRequest("tasks", id, "lease", "One task"),
    `${requests}/${id}/result`,
    "PUT",
    { lease: "lease", answer: "One task" },
  );
  const path = "/v1/decisions/schedule/calendar";
  const proposal = {
    id,
    workspace: "calendar" as const,
    sourceId: id,
    expectedSourceRevision: "2",
    scheduledAt: "2026-11-22T14:00:00Z",
    reason: "Free after lunch",
  };
  await check(c.listScheduleProposals("calendar"), path);
  await check(c.getScheduleProposal("calendar", "a/b"), `${path}/a%2Fb`);
  await check(c.createScheduleProposal(proposal), path, "POST", proposal);
  await check(c.answerScheduleProposal("calendar", id, "decline"), `${path}/${id}/answer`, "POST", {
    choice: "decline",
  });
  await check(c.undoScheduleProposal("calendar", id), `${path}/${id}/undo`, "POST");
  await check(
    c.answerScheduleProposal("tasks", id, "accept", "3"),
    `/v1/decisions/schedule/tasks/${id}/answer`,
    "POST",
    {
      choice: "accept",
      expectedRevision: "3",
    },
  );
  await check(
    c.undoScheduleProposal("tasks", id, "4"),
    `/v1/decisions/schedule/tasks/${id}/undo`,
    "POST",
    {
      expectedRevision: "4",
    },
  );
  const deferred = "/v1/decisions/deferred";
  const ref = { id, workspace: "calendar" as const, date, revision: "2" };
  await check(c.listDecisionDeferrals(), deferred);
  await check(c.deferWorkspaceDecision(ref), deferred, "PUT", ref);
});
it("uses owner session paths, opaque cursors and no-store for manager history", async () => {
  const { client: c, check } = transport();
  await check(c.getDesktopActivity(), "/v1/desktop/activity");
  await check(c.getDesktopActivity("a/b"), "/v1/desktop/activity?cursor=a%2Fb");
  const path = "/v1/manager/conversation?timeZone=America%2FChicago";
  await check(c.getManagerConversation("America/Chicago"), path, "GET", undefined, "no-store");
  await check(
    c.getManagerConversation("America/Chicago", id),
    `${path}&before=${id}`,
    "GET",
    undefined,
    "no-store",
  );
  const msg = { id, text: "Keep it", recordOnly: true };
  await check(c.postManagerMessage(msg), "/v1/manager/conversation/messages", "POST", msg);
  const text = { id, text: "Hello" };
  await check(c.postConversationMessage(text), "/v1/texting/conversation/messages", "POST", text);
  await check(
    c.recoverTextingAgentRun("a/b", { action: "close", hostStopped: true }),
    "/v1/texting/agent/runs/a%2Fb/recover",
    "POST",
    { action: "close", hostStopped: true },
  );
});
it("preserves structured denial information and accepts an empty successful body from the platform fetch", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    const c = createApiClient({ baseUrl: "https://local.test" });
    fetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "forbidden",
            message: "Missing scope",
            details: { scope: "today:read" },
            requestId: id,
          },
        },
        { status: 403 },
      ),
    );
    await expect(c.getTodayDashboard()).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
      details: { scope: "today:read" },
      requestId: id,
    });
    fetch.mockResolvedValueOnce(new Response("", { status: 200 }));
    await expect(c.listDecisionDeferrals()).resolves.toBeUndefined();
  } finally {
    fetch.mockRestore();
  }
});

it("fails closed on old servers without retrying a Tasks-only save as a full save", async () => {
  const calls: string[] = [];
  const client = createApiClient({
    baseUrl: "https://local.test",
    fetch: async (url) => {
      calls.push(String(url));
      return Response.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 });
    },
  });
  await expect(client.saveWeeklyReview("tasks")).rejects.toThrow();
  expect(calls).toEqual(["https://local.test/v1/today/weekly-review/tasks"]);
});
