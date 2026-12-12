import {
  addFinanceSetupBillInputSchema,
  confirmFinanceSetupDraftInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { FinanceMutationContext } from "../finance/context.js";
import type { createFinanceSetupDraftService } from "../finance/setup-draft-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/** Guided setup reads and answers; owner identity comes only from authenticated composition. */
export function registerFinanceSetupDraftRoutes({
  app,
  setup,
  authorize,
}: {
  app: Hono<AppEnv>;
  setup: Omit<ReturnType<typeof createFinanceSetupDraftService>, "readReviewedDraft">;
  authorize: (context: Context<AppEnv>) => Promise<FinanceMutationContext>;
}) {
  const root = "/v1/finances/setup/draft";
  app.use(`${root}`, async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });
  app.use(`${root}/*`, async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });
  app.get(root, requireScope("finances:read"), async (context) => {
    z.strictObject({}).parse(context.req.query());
    return context.json({
      draft: await setup.getFinanceSetupDraft(context.get("principal").userId),
    });
  });
  app.post(`${root}/bills`, requireScope("finances:write"), async (context) =>
    context.json(
      await setup.addFinanceSetupBill(
        await parseBody(context, addFinanceSetupBillInputSchema),
        await authorize(context),
      ),
      201,
    ),
  );
  app.post(`${root}/confirm`, requireScope("finances:write"), async (context) =>
    context.json(
      await setup.confirmFinanceSetupDraft(
        await parseBody(
          context,
          confirmFinanceSetupDraftInputSchema.refine(
            (value) => !!value.reviewRevision && (value.pay.length === 0 || !!value.payReview),
            { message: "Reload setup to confirm the current review." },
          ),
        ),
        await authorize(context),
      ),
    ),
  );
}
