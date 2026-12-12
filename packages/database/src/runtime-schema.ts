export * from "./schema.js";

// Drizzle treats views as read-only. Bind the API's writable ledger to the live
// projection using the same column definitions, excluding private archival data.
import { pgTable } from "drizzle-orm/pg-core";
import { financeTransactionColumns } from "./schema.js";
export const financeTransactions = pgTable(
  "finance_active_transactions",
  financeTransactionColumns(),
);
export { financeTransactions as financeProviderEvidenceRows } from "./schema.js";
