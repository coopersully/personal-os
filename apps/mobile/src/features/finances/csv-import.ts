export type CsvProvider = "paypal" | "venmo" | "zelle";
export const csvProviders: Record<CsvProvider, string> = {
  paypal: "PayPal",
  venmo: "Venmo",
  zelle: "Zelle",
};

import { isFinanceExportProvider as isCsvProvider } from "@personal-os/domain";

export { isCsvProvider };

/**
 * Export accounts have no bank connection, even on older snapshots with a reconnect status.
 */
export const csvFed = (account: { provider: string }) => isCsvProvider(account.provider);
export const csvSourceLabel = (provider: string) =>
  isCsvProvider(provider) ? `${csvProviders[provider]} CSV imports` : provider;

export {
  type FinanceCsvPreview as CsvPreview,
  financeCsvByteLimit as csvByteLimit,
  financeCsvLimit as csvLimit,
  financeCsvTooLarge as csvTooLarge,
  type ImportedFinanceRecord as CsvPreviewRow,
  previewFinanceCsv as previewCsv,
} from "@personal-os/domain";
