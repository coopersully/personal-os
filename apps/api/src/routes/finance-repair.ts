import type { Database } from "@personal-os/database";
import {
  applyFinanceAccountRepairInputSchema,
  financeStaleBalancesQuerySchema,
  idSchema,
  requestFinanceAccountRepairInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createFinanceAccountRepairService } from "../finance/account-repair-service.js";
import type { FinanceMutationContext } from "../finance/context.js";
import type { createFinanceDiagnosticsService } from "../finance/diagnostics-service.js";
import type { AppEnv } from "../types.js";
import { requireWorkspaceExecutionRoute } from "../workspace-execution.js";
import { parseBody, requireScope } from "./support.js";

/** Repair account (durable preview, attended apply) and the read-only Finance diagnostics. */
export function registerFinanceRepairRoutes({
  app,
  db,
  diagnostics,
  financeContext,
  repairs,
}: {
  app: Hono<AppEnv>;
  db: Database | undefined;
  diagnostics: ReturnType<typeof createFinanceDiagnosticsService> | undefined;
  financeContext: (context: Context<AppEnv>) => Promise<FinanceMutationContext>;
  repairs: ReturnType<typeof createFinanceAccountRepairService>;
}) {
  const routeId = (context: Context<AppEnv>) => idSchema.parse(context.req.param("id"));
  const userId = (context: Context<AppEnv>) => context.get("principal").userId;
  const diagnose = () => {
    if (!diagnostics) throw new Error("Finance diagnostics are unavailable.");
    return diagnostics;
  };
  // Owner-scoped findings and diagnoses: no HTTP cache may keep or reuse them.
  const noStore = async (context: Context<AppEnv>, next: () => Promise<void>) => {
    context.header("Cache-Control", "no-store");
    await next();
  };
  app.use("/v1/finances/diagnostics/*", noStore);
  app.use("/v1/finances/accounts/:id/repair", noStore);
  app.use("/v1/finances/repairs/*", noStore);

  app.post(
    "/v1/finances/accounts/:id/repair",
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) => {
      const input = await parseBody(context, requestFinanceAccountRepairInputSchema);
      const repair = await repairs.requestRepair(
        routeId(context),
        input,
        await financeContext(context),
      );
      // Accepted, not finished: the bank read continues in the background.
      return context.json({ repair }, 202);
    },
  );
  app.get("/v1/finances/accounts/:id/repair", async (context) =>
    context.json({ repair: await repairs.getLatestRepair(userId(context), routeId(context)) }),
  );
  app.get("/v1/finances/repairs/:id", async (context) =>
    context.json({ repair: await repairs.getRepair(userId(context), routeId(context)) }),
  );
  app.post(
    "/v1/finances/repairs/:id/apply",
    requireScope("finances:execute"),
    requireWorkspaceExecutionRoute(db, "finances"),
    async (context) =>
      context.json({
        repair: await repairs.applyRepair(
          routeId(context),
          await parseBody(context, applyFinanceAccountRepairInputSchema),
          await financeContext(context),
        ),
      }),
  );

  app.get("/v1/finances/diagnostics/upkeep", async (context) =>
    context.json({ diagnosis: await diagnose().explainUpkeep(userId(context)) }),
  );
  app.get("/v1/finances/diagnostics/leftover-accounts", async (context) =>
    context.json({ diagnosis: await diagnose().leftoverAccounts(userId(context)) }),
  );
  app.get("/v1/finances/diagnostics/missing-source-facts", async (context) =>
    context.json({ diagnosis: await diagnose().missingSourceFacts(userId(context)) }),
  );
  app.get("/v1/finances/diagnostics/stale-balances", async (context) => {
    const query = financeStaleBalancesQuerySchema.parse(context.req.query());
    return context.json({
      diagnosis: await diagnose().staleBalances(userId(context), query.thresholdDays),
    });
  });
  app.get("/v1/finances/diagnostics/connections", async (context) =>
    context.json({ diagnosis: await diagnose().connectionHealth(userId(context)) }),
  );
}
