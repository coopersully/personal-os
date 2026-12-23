import { Hono } from "hono";
import { vi } from "vitest";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerMailStewardshipRoutes } from "./mail-stewardship.js";

const id = "11111111-1111-4111-8111-111111111111";

function testApp(
  scopes: Array<"mail:read" | "mail:write">,
  actorType: Principal["actorType"] = "user",
) {
  const app = new Hono<AppEnv>();
  const principal: Principal = {
    actorId: id,
    actorType,
    scopes: new Set(scopes),
    userId: id,
  };
  app.use("*", async (context, next) => {
    context.set("principal", principal);
    context.set("requestId", "mail-route-test");
    await next();
  });
  const maintenance = {
    getRun: vi.fn(async () => ({ id, domain: "mail", status: "completed" })),
    maintain: vi.fn(async () => ({
      run: { id, domain: "mail", status: "completed_with_questions" },
      summary: "One question remains.",
      verification: { blockers: [], checkedAt: "2026-08-25T16:00:00.000Z", status: "questions" },
    })),
  };
  const stewardship = {
    answerQuestions: vi.fn(async () => ({ answered: [], skipped: [] })),
    answerQuestion: vi.fn(async () => ({ id, status: "answered", version: 2 })),
    createFeedback: vi.fn(),
    createObligation: vi.fn(),
    getQuestion: vi.fn(async () => ({ id, status: "open", version: 3 })),
    getReview: vi.fn(),
    getStatus: vi.fn(async () => ({ domain: "mail", state: "needs_input" })),
    getThreadStewardship: vi.fn(),
    listObligations: vi.fn(async () => ({ items: [], nextCursor: null, total: 0 })),
    listQuestions: vi.fn(async () => ({ items: [], nextCursor: null, total: 0 })),
    previewResponseBrief: vi.fn(),
    setDisposition: vi.fn(),
    updateObligation: vi.fn(),
  };
  registerMailStewardshipRoutes({
    app,
    maintenance: maintenance as never,
    mutationContext: (context) => ({
      principal: context.get("principal"),
      requestId: context.get("requestId"),
    }),
    stewardship: stewardship as never,
  });
  app.onError((error, context) => errorResponse(error, context));
  return { app, maintenance, stewardship };
}

describe("Mail stewardship routes", () => {
  it("lists questions and obligations for readers with parsed filters", async () => {
    const { app, stewardship } = testApp(["mail:read"], "agent");
    const questions = await app.request("/v1/mail/questions?status=answered&limit=5&cursor=next");
    expect(questions.status).toBe(200);
    await expect(questions.json()).resolves.toEqual({ items: [], nextCursor: null, total: 0 });
    expect(stewardship.listQuestions).toHaveBeenCalledWith(id, {
      cursor: "next",
      limit: 5,
      status: "answered",
    });
    expect((await app.request("/v1/mail/obligations?states=open,resolved")).status).toBe(200);
    expect(stewardship.listObligations).toHaveBeenCalledWith(id, {
      limit: 100,
      states: ["open", "resolved"],
    });
    await app.request("/v1/mail/obligations");
    expect(stewardship.listObligations).toHaveBeenLastCalledWith(id, {
      limit: 100,
      states: ["open", "waiting", "deferred"],
    });
    expect((await app.request("/v1/mail/obligations?states=unknown")).status).toBe(400);
    expect((await app.request("/v1/mail/questions?status=unknown")).status).toBe(400);
    expect((await testApp([]).app.request("/v1/mail/obligations")).status).toBe(403);
  });

  it("loads an exact question for human and agent Mail readers", async () => {
    const { app, stewardship } = testApp(["mail:read"]);
    const response = await app.request(`/v1/mail/questions/${id}`);
    expect(response.status).toBe(200);
    expect(stewardship.getQuestion).toHaveBeenCalledWith(id, id);
    const agent = testApp(["mail:read"], "agent");
    expect((await agent.app.request(`/v1/mail/questions/${id}`)).status).toBe(200);
    expect(agent.stewardship.getQuestion).toHaveBeenCalledWith(id, id);
  });

  it("dispatches one maintenance intent and returns the honest API result", async () => {
    const { app, maintenance } = testApp(["mail:read", "mail:write"]);
    const response = await app.request("/v1/mail/maintenance", {
      body: JSON.stringify({ scope: { type: "all_outstanding" } }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      run: { domain: "mail", status: "completed_with_questions" },
      verification: { status: "questions" },
      // Without a memory service the memory section reads as null.
      memory: null,
    });
    expect(maintenance.maintain).toHaveBeenCalledOnce();
  });

  it("requires mail:write for surgical mutations and mail:read for status", async () => {
    const { app, stewardship } = testApp(["mail:read"]);

    expect((await app.request("/v1/mail/status")).status).toBe(200);
    const answer = await app.request(`/v1/mail/questions/${id}/answer`, {
      body: JSON.stringify({ answer: "reference", expectedVersion: 1, generalize: false }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });

    expect(answer.status).toBe(403);
    expect(stewardship.answerQuestion).not.toHaveBeenCalled();
    const answers = await app.request("/v1/mail/questions/answers", {
      body: JSON.stringify({
        answers: [{ answer: "reference", expectedVersion: 1, questionId: id }],
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(answers.status).toBe(403);
    expect(stewardship.answerQuestions).not.toHaveBeenCalled();
  });

  it("sends a batch of answers once, each question at most once", async () => {
    const { app, stewardship } = testApp(["mail:read", "mail:write"]);
    const send = (answers: unknown[]) =>
      app.request("/v1/mail/questions/answers", {
        body: JSON.stringify({ answers }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
    const answer = { answer: "reference", expectedVersion: 1, questionId: id };
    const saved = await send([answer]);
    expect(saved.status).toBe(200);
    await expect(saved.json()).resolves.toEqual({ answered: [], skipped: [] });
    expect(stewardship.answerQuestions).toHaveBeenCalledWith(
      expect.any(String),
      { answers: [answer] },
      expect.anything(),
    );
    expect((await send([])).status).toBe(400);
    expect((await send([answer, answer])).status).toBe(400);
    expect(stewardship.answerQuestions).toHaveBeenCalledOnce();
  });

  it("keeps direct stewardship mutations human-only while allowing agent maintenance", async () => {
    const { app, maintenance, stewardship } = testApp(["mail:read", "mail:write"], "agent");

    expect(
      (
        await app.request("/v1/mail/maintenance", {
          body: JSON.stringify({ scope: { type: "all_outstanding" } }),
          headers: { "content-type": "application/json" },
          method: "POST",
        })
      ).status,
    ).toBe(200);
    expect(maintenance.maintain).toHaveBeenCalledOnce();

    const answer = await app.request(`/v1/mail/questions/${id}/answer`, {
      body: JSON.stringify({ answer: "reference", expectedVersion: 1, generalize: false }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(answer.status).toBe(403);
    expect(stewardship.answerQuestion).not.toHaveBeenCalled();
  });
});
