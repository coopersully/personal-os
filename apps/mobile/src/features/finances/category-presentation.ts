import { allocatedCategory } from "@personal-os/client-features/finance";
import {
  type FinanceGroupIcon,
  type FinanceTransaction,
  financeCategoryLabel,
  financeGroupIcon,
} from "@personal-os/domain";
import type { IconName } from "../../components/icons";

const categoryIcons: Record<FinanceGroupIcon, IconName> = {
  category: "categoryTags",
  bucket: "categoryLayers",
  uncategorized: "categoryCircleHelp",
  home: "home",
  groceries: "categoryGroceryCart",
  dining: "categoryDining",
  transport: "categoryTransport",
  travel: "categoryTravel",
  subscriptions: "receipt",
  health: "categoryHealth",
  shopping: "categoryMerchant",
  income: "categoryDollar",
  savings: "finances",
  debt: "wallet",
  education: "categoryEducation",
  gifts: "categoryGift",
  entertainment: "categoryEntertainment",
  lifestyle: "categorySparkles",
};
export function categoryIcon(
  label: string,
  supplied?: FinanceGroupIcon,
  fallback: "category" | "bucket" | "uncategorized" = "category",
): IconName {
  return categoryIcons[supplied ?? financeGroupIcon(label, fallback)];
}

/** End-of-local-day allowance avoids flagging ordinary spending throughout the first day. */
export function budgetPace(
  spent: number,
  limit: number,
  timezone: string | null | undefined,
  now = new Date(),
) {
  if (!Number.isFinite(spent) || !Number.isFinite(limit) || limit <= 0) return "unknown";
  if (spent > limit) return "over";
  if (!timezone) return "unknown";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const days = new Date(Date.UTC(part("year"), part("month"), 0)).getUTCDate();
  return spent / limit > part("day") / days ? "high" : "normal";
}

/** The words for a category: a provider's raw code reads as words, a person's name stays as typed. */
export const categoryLabel = financeCategoryLabel;

/** Read the entire active breakdown, even when only one share matched the query. */
export function transactionCategory(
  item: Pick<FinanceTransaction, "amount" | "allocations" | "category">,
): string | null {
  const split = allocatedCategory(item);
  if (!split) return item.category ? categoryLabel(item.category) : null;
  if (split.name) return categoryLabel(split.name);
  return split.id ? (item.category ? categoryLabel(item.category) : "Split") : null;
}

export function transactionCategoryLabel(
  item: Pick<FinanceTransaction, "amount" | "allocations" | "category">,
) {
  return transactionCategory(item) ?? "Uncategorized";
}

/** A plan line's name. An agent may key one "take-home-pay" or "groceries"; a person never typed that. */
export const planLineName = (key: string) =>
  /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(key)
    ? key.replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase())
    : categoryLabel(key);
