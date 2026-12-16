import {
  type FinanceTransaction,
  financeSpendingQuerySchema,
  financeSpendingReferenceFilterSchema,
  financeStatementActionSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { FinanceTransaction as Executor } from "../finance/context.js";
import type { createFinanceSpendingService } from "../finance/spending-service.js";
import { selectFinanceSpendingReferences } from "../finance/spending-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireFeatureAccess, requireHuman, requireScope } from "./support.js";

/** Finance read route; service owner comes exclusively from the authenticated principal. */
export function registerFinanceSpendingRoute(input: {
  app: Hono<AppEnv>;
  spending?: ReturnType<typeof createFinanceSpendingService> | undefined;
  readTransactions?:
    | ((userId: string, ids: string[], tx: Executor) => Promise<FinanceTransaction[]>)
    | undefined;
}) {
  input.app.post(
    "/v1/finances/spending/statements",
    requireFeatureAccess("finances"),
    requireHuman,
    requireScope("finances:read"),
    requireScope("finances:write"),
    async (context) => {
      if (!input.spending) throw new AppError("service_unavailable", "Statements are unavailable.");
      context.header("Cache-Control", "no-store");
      return context.json(
        await input.spending.manageStatement(
          context.get("principal").userId,
          await parseBody(context, financeStatementActionSchema),
          context.get("requestId"),
        ),
      );
    },
  );
  input.app.get(
    "/v1/finances/spending",
    requireFeatureAccess("finances"),
    requireScope("finances:read"),
    async (context) => {
      const selection = (key: string) => {
        const mode = context.req.query(`${key}Selection`);
        if (mode === "none") return [];
        if (mode === "all" || (mode === undefined && context.req.queries(key) === undefined))
          return null;
        if (mode !== undefined && mode !== "selected")
          throw new AppError("invalid_request", "Invalid spending selection.");
        return (context.req.queries(key) ?? []).map((id) =>
          key === "categoryIds" && id === "uncategorized" ? null : id,
        );
      };
      const boolean = (key: string, fallback: boolean) => {
        const raw = context.req.query(key);
        if (raw === undefined) return fallback;
        if (raw !== "true" && raw !== "false")
          throw new AppError("invalid_request", "Invalid spending option.");
        return raw === "true";
      };
      const query = financeSpendingQuerySchema.parse({
        scope: {
          from: context.req.query("from"),
          through: context.req.query("through"),
          timezone: context.req.query("timezone"),
          accountIds: selection("accountIds"),
          categoryIds: selection("categoryIds"),
          basis: context.req.query("basis") ?? "personal_cost",
          includePending: boolean("includePending", true),
          subtractRefunds: boolean("subtractRefunds", true),
        },
        grouping: context.req.query("grouping"),
        includeUncategorized: boolean("includeUncategorized", true),
      });
      if (!input.spending) throw new AppError("service_unavailable", "Spending is unavailable.");
      context.header("Cache-Control", "no-store");
      return context.json({
        spending: await input.spending.readSpending(context.get("principal").userId, query),
      });
    },
  );
  input.app.post(
    "/v1/finances/spending/transactions",
    requireScope("finances:read"),
    async (context) => {
      const body = await parseBody(
        context,
        z
          .object({
            filter: financeSpendingReferenceFilterSchema,
            cursor: z.string().max(100).optional(),
            limit: z.number().int().min(1).max(100).default(50),
          })
          .strict(),
      );
      const { spending, readTransactions } = input;
      if (!spending || !readTransactions)
        throw new AppError("service_unavailable", "Spending transaction detail is unavailable.");
      return spending.withSnapshot(async (tx) => {
        const owner = context.get("principal").userId;
        const dashboard = await spending.readSpending(owner, body.filter.query, tx);
        const selection = selectFinanceSpendingReferences(
          dashboard,
          body.filter,
          body.cursor,
          body.limit,
        );
        const records = new Map(
          (await readTransactions(owner, selection.transactionIds, tx)).map((row) => [row.id, row]),
        );
        const sources = new Map(dashboard.transactions.map((row) => [row.id, row]));
        const items = selection.transactionIds.map((id) => {
          const row = records.get(id);
          const source = sources.get(id);
          if (
            !row ||
            !source?.updatedAt ||
            row.updatedAt !== source.updatedAt ||
            row.accountId !== source.accountId
          )
            throw new AppError(
              "conflict",
              "A transaction changed while loading. Return to Spending and reopen this selection.",
            );
          return row;
        });
        const { transactionIds: _ids, ...result } = selection;
        context.header("Cache-Control", "no-store");
        return context.json({ ...result, items });
      });
    },
  );
}
