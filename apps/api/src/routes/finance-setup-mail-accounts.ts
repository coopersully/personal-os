import { answerFinanceMailAccountInputSchema, idSchema } from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { FinanceMutationContext } from "../finance/context.js";
import type { createFinanceMailAccountsService } from "../finance/mail-accounts-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/** Accounts found in connected Mail during setup; owner identity comes only from composition. */
export function registerFinanceSetupMailAccountRoutes({
  app,
  mailAccounts,
  authorize,
}: {
  app: Hono<AppEnv>;
  mailAccounts: ReturnType<typeof createFinanceMailAccountsService>;
  authorize: (context: Context<AppEnv>) => Promise<FinanceMutationContext>;
}) {
  const root = "/v1/finances/setup/mail-accounts";
  for (const path of [root, `${root}/*`])
    app.use(path, requireScope("mail:read"), async (context, next) => {
      context.header("Cache-Control", "no-store");
      await next();
    });
  app.get(root, requireScope("finances:read"), async (context) => {
    z.strictObject({}).parse(context.req.query());
    return context.json(await mailAccounts.getFinanceMailAccounts(context.get("principal").userId));
  });
  app.post(`${root}/scan`, requireScope("finances:write"), async (context) => {
    z.strictObject({}).parse(await context.req.json().catch(() => ({})));
    return context.json(await mailAccounts.scanFinanceMailAccounts(await authorize(context)));
  });
  app.post(`${root}/:id/answer`, requireScope("finances:write"), async (context) =>
    context.json(
      await mailAccounts.answerFinanceMailAccount(
        idSchema.parse(context.req.param("id")),
        await parseBody(context, answerFinanceMailAccountInputSchema),
        await authorize(context),
      ),
    ),
  );
}
