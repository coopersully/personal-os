import { isFinanceProviderCategoryCode } from "./months.js";

/** The category a bank's detailed code belongs in when it differs from the rest of its group. */
const detailedCategories: Record<string, string> = {
  FOOD_AND_DRINK_GROCERIES: "Groceries",
  GENERAL_SERVICES_AUTOMOTIVE: "Auto & Transport",
  GENERAL_SERVICES_EDUCATION: "Education",
  GENERAL_SERVICES_INSURANCE: "Insurance",
  GENERAL_SERVICES_STORAGE: "Bills & Utilities",
  GOVERNMENT_AND_NON_PROFIT_DONATIONS: "Gifts & Donations",
  GOVERNMENT_AND_NON_PROFIT_TAX_PAYMENT: "Taxes",
  LOAN_PAYMENTS_CAR_PAYMENT: "Auto & Transport",
  LOAN_PAYMENTS_MORTGAGE_PAYMENT: "Housing",
  RENT_AND_UTILITIES_RENT: "Housing",
};

/** Where the rest of each group goes. `OTHER` is missing because it says nothing. */
const primaryCategories: Record<string, string> = {
  BANK_FEES: "Fees",
  ENTERTAINMENT: "Entertainment",
  FOOD_AND_DRINK: "Dining",
  GENERAL_MERCHANDISE: "Shopping",
  GENERAL_SERVICES: "Services",
  GOVERNMENT_AND_NON_PROFIT: "Fees",
  HOME_IMPROVEMENT: "Shopping",
  INCOME: "Income",
  LOAN_PAYMENTS: "Debt Payments",
  MEDICAL: "Health",
  PERSONAL_CARE: "Personal Care",
  RENT_AND_UTILITIES: "Bills & Utilities",
  TRANSFER_IN: "Transfers",
  TRANSFER_OUT: "Transfers",
  TRANSPORTATION: "Auto & Transport",
  TRAVEL: "Travel",
};

/**
 * The nohmi category for a bank's codes, so its guess lands in the same category a person or an
 * agent would pick and one kind of spending is never listed under two names. Null when the bank
 * only said "other". A name that is not one of the bank's codes is returned as written.
 */
export function financeCategoryForProvider(
  primary: string | null | undefined,
  detailed?: string | null,
): string | null {
  if (!primary) return null;
  if (!isFinanceProviderCategoryCode(primary)) return primary;
  // A detail from another group says nothing about this one.
  const specific = detailed?.startsWith(`${primary}_`) ? detailedCategories[detailed] : undefined;
  return specific ?? primaryCategories[primary] ?? null;
}
