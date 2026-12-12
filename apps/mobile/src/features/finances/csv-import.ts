export type CsvProvider = "paypal" | "venmo" | "zelle";
export const csvProviders: Record<CsvProvider, string> = {
  paypal: "PayPal",
  venmo: "Venmo",
  zelle: "Zelle",
};
export const isCsvProvider = (value: string): value is CsvProvider =>
  Object.hasOwn(csvProviders, value);

/**
 * A PayPal, Venmo or Zelle account is kept by hand and fed by CSV imports. The server files it
 * under a status meant for connected accounts, but there is nothing to connect or reconnect.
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
