import { financeActionTarget } from "@personal-os/client-features/navigation";
import { idSchema } from "@personal-os/domain";
import { readSpendingOrigin } from "./spending-origin";

/**
 * Accepted values per query key: a fixed list, any single value (`true`), or a record id (`"id"`).
 * A location missing a `required` key stays with the compatibility renderer.
 */
type Field = readonly string[] | true | "id";
type View = { fields: Readonly<Record<string, Field>>; required?: readonly string[] };

const views: Record<string, View> = {
  "/finances": { fields: {} },
  "/finances/accounts": { fields: { accountSearch: true } },
  "/finances/spending": {
    fields: {
      origin: true,
      period: ["today", "week", "month", "custom"],
      mode: ["Summary", "Transactions"],
    },
  },
  "/finances/plan": { fields: { view: ["Budget", "Cash flow", "Wealth"] } },
  // `transactionId` attaches a transaction to the next message (a transaction's "Message nohmi").
  "/finances/assistant": {
    fields: { view: ["For you", "Conversation", "Activity"], transactionId: "id", review: true },
  },
  // `message` is the referenced source message the transcript opens at.
  "/finances/chat": { fields: { message: "id" } },
  // Only the single-transaction link (search, association file, server work) is Expo's; the
  // ledger itself, with its filters, imports and checks, stays with the compatibility renderer.
  "/finances/transactions": { fields: { transactionId: "id" }, required: ["transactionId"] },
};

/** Keep the active section when opening the browser's expanded Finance tools. */
export function expandedFinanceRoute(pathname: string, search: string) {
  let path = pathname.replace(/\/+$/, "");
  if (
    ![
      "/finances",
      "/finances/accounts",
      "/finances/spending",
      "/finances/plan",
      "/finances/transactions",
    ].includes(path)
  )
    return null;
  const params = new URLSearchParams(search);
  if (path === "/finances/plan") {
    const view = params.get("view");
    if (view === "Cash flow") path = "/finances/cashflow";
    if (view === "Wealth") path = "/finances/wealth";
    params.delete("view");
  }
  params.set("layout", "expanded");
  return `${path}?${params}`;
}

const accepts = (field: Field | undefined, value: string) =>
  field === true ||
  (field === "id" ? idSchema.safeParse(value).success : !!field && field.includes(value));

export function isExpoFinanceRoute(path: string, search: string) {
  const view = views[path];
  if (!view) return false;
  const params = new URLSearchParams(search);
  if (params.has("origin") && !readSpendingOrigin(params.get("origin"))) return false;
  if (params.has("review") && !financeActionTarget(params.get("review") ?? undefined)) return false;
  return (
    (view.required ?? []).every((field) => params.has(field)) &&
    [...params].every(
      ([field, value]) => params.getAll(field).length === 1 && accepts(view.fields[field], value),
    )
  );
}

const isRecordId = (value: string | undefined): value is string =>
  !!value && idSchema.safeParse(value).success;
const only = (params: URLSearchParams, ...keys: string[]) =>
  [...params.keys()].every((key) => keys.includes(key)) &&
  keys.every((key) => params.getAll(key).length <= 1);

/**
 * The Expo screen a Finance review or notification link opens in the browser (NOH-163), or
 * undefined when the compatibility renderer keeps it. These are the links push, SMS and review
 * projections write (inventory D-8, D-10, W-12, W-13), read after the shared contract made them
 * canonical (`/finances/review?contextualQuestion=<id>` arrives as
 * `/finances?review=finance-contextual:<id>`). The iPhone screens win: a contextual question and
 * a review case open their reference screen, an approval and the open review queue open the
 * Assistant's "For you" page (approvals, transaction reviews, checks), activity opens the
 * Assistant's Activity page and a period review opens the review screen.
 */
export function expoFinanceAlias(path: string, search: string): string | undefined {
  const params = new URLSearchParams(search);
  if (path === "/finances/activity")
    return params.size ? undefined : "/finances/assistant?view=Activity";
  if (path === "/finances/reviews") return params.size ? undefined : "/finances";
  if (path.startsWith("/finances/reviews/")) {
    const id = path.slice("/finances/reviews/".length);
    return !params.size && isRecordId(id)
      ? `/finance-reviews?${new URLSearchParams({ view: "period", id })}`
      : undefined;
  }
  if (path !== "/finances" || !params.has("review") || !only(params, "review")) return undefined;
  const review = params.get("review") ?? "";
  if (review === "open") return "/finances/assistant?view=For+you";
  const [kind, id, ...rest] = review.split(":");
  if (rest.length || !isRecordId(id)) return undefined;
  if (kind === "finance-contextual")
    return `/finance-chat-reference?${new URLSearchParams({ id, kind: "contextual_question" })}`;
  if (kind === "finance-review")
    return `/finance-chat-reference?${new URLSearchParams({ id, kind: "review_case" })}`;
  if (financeActionTarget(review))
    return `/finances/assistant?${new URLSearchParams({ view: "For you", review })}`;
  return undefined;
}
