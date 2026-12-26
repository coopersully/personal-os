import { createFinanceAccountService } from "../account-service.js";
import { createFinanceBalanceBasisService } from "../balance-basis-service.js";
import { createFinanceBudgetBucketService } from "../budget-bucket-service.js";
import { createFinanceDiagnosticsService } from "../diagnostics-service.js";
import { createInboxService } from "../inbox-service.js";
import { createFinanceLedgerService } from "../ledger-service.js";
import { createFinanceMerchantService } from "../merchant-service.js";
import { createFinancePlanningEvidenceService } from "../planning-evidence-service.js";
import { createProfileBudgetService } from "../profile-budget-service.js";
import { createFinanceProviderItemService } from "../provider-item-service.js";
import { createFinanceProviderTransactionEvidenceService } from "../provider-transaction-evidence-service.js";
import { createFinanceRecurringOccurrenceService } from "../recurring-occurrence-service.js";
import { createFinanceRecurringScheduleService } from "../recurring-schedule-service.js";
import { createFinanceReimbursementService } from "../reimbursement-service.js";
import { createSetupService } from "../setup-service.js";
import type { Options } from "./support.js";

/** The smaller Finance services that the parts below share. */
export function createFinanceSubservices(options: Options) {
  const { db, encryptionKey, now, plaid, providerItems: configuredProviderItems } = options;
  const canonicalAccounts = createFinanceAccountService({ db, now });
  const merchants = createFinanceMerchantService({ db, now });
  const budgetBuckets = createFinanceBudgetBucketService({ db, now });
  const inbox = createInboxService({ db, now });
  const canonicalLedger = createFinanceLedgerService({ db, now });
  const planning = createProfileBudgetService({ db, now });
  const recurringSchedules = createFinanceRecurringScheduleService({ db, now });
  const recurringOccurrences = createFinanceRecurringOccurrenceService({ db, now });
  const balanceBases = createFinanceBalanceBasisService({
    db,
    now,
    readOccurrences: recurringOccurrences.listFinanceRecurringOccurrences,
  });
  const planningEvidence = createFinancePlanningEvidenceService({ db, now });
  const setup = createSetupService({ db, now, planning });
  const reimbursements = createFinanceReimbursementService({ db, now });
  const providerItems =
    configuredProviderItems ??
    createFinanceProviderItemService({
      db,
      ...(encryptionKey ? { encryptionKey } : {}),
      ...(plaid ? { plaid } : {}),
      now,
    });
  const providerTransactionEvidence = createFinanceProviderTransactionEvidenceService({
    db,
    now,
    providerItems: {
      readTransactionHistory: (input) => providerItems.readTransactionHistory(input, plaid),
    },
  });
  const ledgerDiagnostics = createFinanceDiagnosticsService({ db, now });
  return {
    providerTransactionEvidence,
    canonicalLedger,
    merchants,
    providerItems,
    reimbursements,
    canonicalAccounts,
    planningEvidence,
    ledgerDiagnostics,
    inbox,
    budgetBuckets,
    planning,
    recurringSchedules,
    recurringOccurrences,
    balanceBases,
    setup,
  };
}

export type FinanceSubservices = ReturnType<typeof createFinanceSubservices>;
