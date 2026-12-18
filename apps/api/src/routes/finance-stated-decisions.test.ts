import type { AccessScope } from "@personal-os/domain";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import type { createFinanceStatedDecisionService } from "../finance/stated-decision-service.js";
import type { AppEnv } from "../types.js";
import { registerFinanceStatedDecisionRoutes } from "./finance-stated-decisions.js";

const id = "11111111-1111-4111-8111-111111111111";
const updatedAt = "2026-12-15T12:00:00.000Z";

function routes(scopes: AccessScope[]) {
  const app = new Hono<AppEnv>();
  const service = {
    recordStatedDecisions: vi.fn(async () => ({ recorded: [], remainingUnverifiedEffects: 0 })),
    undoStatedDecision: vi.fn(async () => ({ decisionId: id })),
  };
  app.use("*", async (context, next) => {
    context.set("principal", {
      actorId: id,
      actorType: "agent",
      scopes: new Set(scopes),
      userId: id,
    });
    context.set("requestId", "request-1");
    await next();
  });
  app.onError(errorResponse);
  registerFinanceStatedDecisionRoutes({
    app,
    service: service as unknown as ReturnType<typeof createFinanceStatedDecisionService>,
  });
  return { app, service };
}

const body = {
  decisions: [
    {
      effectId: id,
      transactionId: id,
      expectedTransactionUpdatedAt: updatedAt,
      categoryId: id,
      statement: "Joe's Pizza is Dining.",
      statedAt: updatedAt,
    },
  ],
};

function post(app: Hono<AppEnv>, path: string, payload: unknown) {
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

describe("Finance stated-decision routes", () => {
  it("require finances:execute to record or undo", async () => {
    const { app, service } = routes(["finances:read", "finances:write"]);
    expect((await post(app, "/v1/finances/stated-decisions", body)).status).toBe(403);
    expect(
      (
        await post(app, `/v1/finances/stated-decisions/${id}/undo`, {
          expectedTransactionUpdatedAt: updatedAt,
        })
      ).status,
    ).toBe(403);
    expect(service.recordStatedDecisions).not.toHaveBeenCalled();
    expect(service.undoStatedDecision).not.toHaveBeenCalled();
  });

  it("records decisions and passes the exact undo revision through", async () => {
    const { app, service } = routes(["finances:read", "finances:write", "finances:execute"]);
    const recorded = await post(app, "/v1/finances/stated-decisions", body);
    expect(recorded.status).toBe(201);
    expect(recorded.headers.get("cache-control")).toBe("no-store");
    expect(service.recordStatedDecisions).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: "request-1" }),
      body,
    );
    expect(
      (
        await post(app, `/v1/finances/stated-decisions/${id}/undo`, {
          expectedTransactionUpdatedAt: updatedAt,
        })
      ).status,
    ).toBe(200);
    expect(service.undoStatedDecision).toHaveBeenCalledWith(expect.anything(), id, {
      expectedTransactionUpdatedAt: updatedAt,
    });
    expect((await post(app, `/v1/finances/stated-decisions/${id}/undo`, {})).status).toBe(400);
  });
});
