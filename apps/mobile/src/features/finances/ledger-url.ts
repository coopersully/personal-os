import {
  type FinanceTransactionQuery,
  financeTransactionQuerySchema,
  idSchema,
  transactionSelectionLimit,
} from "@personal-os/domain";
import { queryParams } from "../../navigation/query-params";
// Type only: the guard runs inside navigation dispatch, which must not load screen modules.
import type { TransactionView } from "./transaction-filters";

/**
 * The browser transaction ledger's address (`/finances/transactions`, inventory A-F8). The
 * address is the state: every filter the Expo ledger can honor is read from it and written back
 * to it, so reload, back and shared links reopen the same view. The keys are the ones the web
 * ledger already writes (`transaction-controls.tsx`, `transaction-query.ts`), and every value is
 * checked against the API's own `financeTransactionQuerySchema`, so a link either opens exactly
 * what it names here or stays with the compatibility renderer. Nothing is silently dropped.
 */
export type LedgerState = {
  view: TransactionView;
  search: string;
  pending: "all" | "pending" | "posted";
  from?: string;
  to?: string;
  /** The transaction open over the ledger. */
  transactionId?: string;
};

export const defaultLedger: LedgerState = {
  view: {
    categoryIds: [],
    uncategorized: false,
    accountIds: [],
    flow: "all",
    minAmount: null,
    maxAmount: null,
    notes: "any",
    review: "all",
    sortBy: "date",
    sortDirection: "desc",
  },
  search: "",
  pending: "all",
};

/** Keys that may repeat: the web ledger appends one `accountId`/`categoryId` per choice. */
const repeatable = new Set(["accountId", "categoryId"]);
const singleKeys = new Set([
  "transactionId",
  "search",
  "accountIds",
  "categoryIds",
  "uncategorized",
  "flow",
  "amountCurrency",
  "minAmount",
  "maxAmount",
  "hasNotes",
  "from",
  "to",
  "pending",
  "reviewState",
  "review",
  "sortBy",
  "sortDirection",
  // The web ledger's table presentation; it is what the Expo ledger draws.
  "view",
]);

const shape = financeTransactionQuerySchema.shape;
function parsed<K extends keyof typeof shape>(key: K, value: string | null) {
  if (value === null) return undefined;
  const result = shape[key].safeParse(value);
  return result.success ? (result.data as FinanceTransactionQuery[K]) : null;
}

/** Unique ids from single and list keys, or null when any is malformed or there are too many. */
function ids(params: URLSearchParams, single: string, list: "accountIds" | "categoryIds") {
  const values = params.getAll(single);
  if (!values.every((value) => idSchema.safeParse(value).success)) return null;
  const listed = parsed(list, params.get(list));
  if (listed === null) return null;
  const all = [...new Set([...values, ...(listed ?? [])])];
  return all.length <= transactionSelectionLimit ? all : null;
}

/**
 * The ledger a `/finances/transactions` query names, or null when the Expo ledger cannot honor
 * it: an unknown key (imports, checks, exact spending evidence, cards, grouping, merchants), a
 * repeated single-valued key, or a value the transaction API would refuse.
 */
export function readLedger(search: string | URLSearchParams): LedgerState | null {
  const params = new URLSearchParams(search);
  for (const key of new Set(params.keys())) {
    if (repeatable.has(key)) continue;
    if (!singleKeys.has(key) || params.getAll(key).length !== 1) return null;
  }
  const transactionId = params.get("transactionId");
  if (transactionId !== null && !idSchema.safeParse(transactionId).success) return null;
  const accountIds = ids(params, "accountId", "accountIds");
  const categoryIds = ids(params, "categoryId", "categoryIds");
  const uncategorized = parsed("uncategorized", params.get("uncategorized"));
  const flow = parsed("flow", params.get("flow"));
  const amountCurrency = parsed("amountCurrency", params.get("amountCurrency"));
  const minAmount = parsed("minAmount", params.get("minAmount"));
  const maxAmount = parsed("maxAmount", params.get("maxAmount"));
  const hasNotes = parsed("hasNotes", params.get("hasNotes"));
  const from = parsed("from", params.get("from"));
  const to = parsed("to", params.get("to"));
  const sortBy = parsed("sortBy", params.get("sortBy"));
  const sortDirection = parsed("sortDirection", params.get("sortDirection"));
  // `reviewState` is current; `review` is the older spelling of the same filter.
  if (params.has("reviewState") && params.has("review")) return null;
  const review = parsed("review", params.get("reviewState") ?? params.get("review"));
  const text = params.get("search");
  const searched = text === null ? "" : parsed("search", text);
  const pending = params.get("pending");
  if (
    !accountIds ||
    !categoryIds ||
    [uncategorized, flow, minAmount, maxAmount, hasNotes, from, to, sortBy, sortDirection].some(
      (value) => value === null,
    ) ||
    amountCurrency === null ||
    (!!amountCurrency && minAmount == null && maxAmount == null) ||
    review === null ||
    searched === null ||
    searched === undefined ||
    (pending !== null && pending !== "pending" && pending !== "posted") ||
    (params.has("view") && params.get("view") !== "table") ||
    (minAmount != null && maxAmount != null && minAmount > maxAmount) ||
    (from && to && from > to)
  )
    return null;
  return {
    view: {
      accountIds,
      categoryIds,
      uncategorized: uncategorized === true,
      flow: flow ?? "all",
      ...(amountCurrency ? { amountCurrency } : {}),
      minAmount: minAmount ?? null,
      maxAmount: maxAmount ?? null,
      notes: hasNotes === undefined ? "any" : hasNotes ? "with" : "without",
      review: review ?? "all",
      sortBy: sortBy ?? "date",
      sortDirection: sortDirection ?? (sortBy ? defaultDirection[sortBy] : "desc"),
    },
    search: searched,
    pending: pending ?? "all",
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(transactionId ? { transactionId } : {}),
  };
}

const defaultDirection: Record<TransactionView["sortBy"], "asc" | "desc"> = {
  date: "desc",
  amount: "desc",
  merchant: "asc",
};

/**
 * The canonical address of a ledger: only what differs from the default, in one fixed order,
 * with account and category choices as the API's comma lists (both hosts read them).
 */
export function ledgerHref(ledger: LedgerState) {
  const { view } = ledger;
  const params = new URLSearchParams();
  const set = (key: string, value: string | number | null | undefined | false) => {
    if (value !== null && value !== undefined && value !== false && value !== "")
      params.set(key, String(value));
  };
  set("search", ledger.search.trim());
  set("accountIds", view.accountIds.join(","));
  set("categoryIds", view.categoryIds.join(","));
  set("uncategorized", view.uncategorized && "true");
  set("flow", view.flow !== "all" && view.flow);
  set("amountCurrency", view.amountCurrency);
  set("minAmount", view.minAmount);
  set("maxAmount", view.maxAmount);
  set("hasNotes", view.notes !== "any" && String(view.notes === "with"));
  set("from", ledger.from);
  set("to", ledger.to);
  set("pending", ledger.pending !== "all" && ledger.pending);
  set("reviewState", view.review !== "all" && view.review);
  if (view.sortBy !== "date" || view.sortDirection !== "desc") {
    set("sortBy", view.sortBy);
    set("sortDirection", view.sortDirection);
  }
  set("transactionId", ledger.transactionId);
  const query = params.toString();
  return `/finances/transactions${query ? `?${query}` : ""}`;
}

/** Expo merges query keys. Explicitly remove omitted fields and the older repeatable aliases. */
export function ledgerParams(ledger: LedgerState) {
  return queryParams(ledgerHref(ledger), [...singleKeys, ...repeatable]);
}
