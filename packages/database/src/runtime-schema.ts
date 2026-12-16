export * from "./schema.js";

// Drizzle treats views as read-only. Bind the API's writable ledger to the live
// projection using the same column definitions, excluding private archival data.
import { pgTable } from "drizzle-orm/pg-core";
import {
  financeCoverageColumns,
  financeMembershipColumns,
  financeRelationshipColumns,
  financeTransactionColumns,
} from "./schema.js";
export const financeTransactions = pgTable(
  "finance_active_transactions",
  financeTransactionColumns(),
);
export { financeTransactions as financeProviderEvidenceRows } from "./schema.js";

// Retired event history stays at the same primary keys. Only disposition writers
// address the base tables; canonical live reads and links use these projections.
export const financeTransactionRelationships = pgTable(
  "finance_active_transaction_relationships",
  financeRelationshipColumns(),
);
export const financeEventTransactions = pgTable(
  "finance_active_event_transactions",
  financeMembershipColumns(),
);
export {
  financeEventTransactions as financeMembershipHistory,
  financeTransactionRelationships as financeRelationshipHistory,
} from "./schema.js";

// Only the disposition writer needs invalidated statement evidence.
export const financeTransactionCoverage = pgTable(
  "finance_active_transaction_coverage",
  financeCoverageColumns(),
);
export { financeTransactionCoverage as financeCoverageHistory } from "./schema.js";
