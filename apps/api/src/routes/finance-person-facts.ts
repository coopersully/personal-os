import { setFinancePersonFactsInputSchema } from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { FinancePersonFactsService } from "../finance/person-facts-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/**
 * The owner-only Finance position inputs: commitments before the next payday and the protection
 * floor. Owner identity comes only from authentication.
 */
export function registerFinancePersonFactRoutes({
  app,
  service,
}: {
  app: Hono<AppEnv>;
  service: Pick<FinancePersonFactsService, "read" | "set">;
}) {
  const root = "/v1/finances/person-facts";
  app.use(root, async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get(root, requireScope("finances:read"), async (c) => {
    z.strictObject({}).parse(c.req.query());
    return c.json(await service.read(c.get("principal").userId));
  });
  app.put(root, requireScope("finances:read"), requireScope("finances:write"), async (c) =>
    c.json(
      await service.set(c.get("principal"), await parseBody(c, setFinancePersonFactsInputSchema)),
    ),
  );
}
