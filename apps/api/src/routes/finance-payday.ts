import { answerFinancePaydaySchema, changeFinancePaydaySchema } from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { createFinancePaydayService } from "../finance/payday-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/**
 * Payday: what arrived, what the next bills need, and one hold question per goal. Answers only
 * change Safe to spend, so they need the ordinary write scope and every one can be undone.
 */
export function registerFinancePaydayRoutes({
  app,
  payday,
}: {
  app: Hono<AppEnv>;
  payday: ReturnType<typeof createFinancePaydayService>;
}) {
  const root = "/v1/finances/payday";
  for (const path of [root, `${root}/*`])
    app.use(path, requireScope("finances:read"), async (context, next) => {
      context.header("Cache-Control", "no-store");
      await next();
    });
  const actor = (context: Context<AppEnv>) => ({
    principal: context.get("principal"),
    requestId: context.get("requestId"),
  });
  app.get(root, async (c) => {
    z.strictObject({}).parse(c.req.query());
    return c.json({ payday: await payday.read(c.get("principal").userId) });
  });
  app.post(`${root}/answer`, requireScope("finances:write"), async (c) =>
    c.json({
      payday: await payday.answer(actor(c), await parseBody(c, answerFinancePaydaySchema)),
    }),
  );
  app.post(`${root}/moved`, requireScope("finances:write"), async (c) =>
    c.json({
      payday: await payday.markMoved(actor(c), await parseBody(c, changeFinancePaydaySchema)),
    }),
  );
  app.post(`${root}/schedule/undo`, requireScope("finances:write"), async (c) =>
    c.json({
      payday: await payday.undoCorrection(actor(c), await parseBody(c, changeFinancePaydaySchema)),
    }),
  );
  app.post(`${root}/undo`, requireScope("finances:write"), async (c) =>
    c.json({ payday: await payday.undo(actor(c), await parseBody(c, changeFinancePaydaySchema)) }),
  );
}
