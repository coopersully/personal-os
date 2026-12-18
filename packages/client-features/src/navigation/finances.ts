import {
  type FamilyParse,
  href,
  invalid,
  isId,
  isToken,
  parseLegacyReview,
  readKeys,
  unmodeled,
  valid,
} from "./url.js";

/**
 * Finance destinations, one per modeled section. Canonical paths: `/finances[?review=]`,
 * `/finances/chat[?message=<id>]`, `/finances/accounts[?accountSearch=]`,
 * `/finances/spending[?period=&mode=]`, `/finances/plan[?view=]`, `/finances/assistant[?view=]` and
 * `/finances/transactions[?transactionId=<id>]` (the search and association-file link).
 * Legacy: `/finances/overview` and `/finances/budgets` (the web redirect to the plan), and
 * `/finances/review[/*]` with an item key, which becomes `/finances?review=<token>`. Every other
 * Finance subpath or key is unmodeled and stays with the compatibility renderer.
 */
export const financePeriods = ["today", "week", "month", "year", "custom"] as const;
export const financeSpendingModes = ["Summary", "Transactions"] as const;
export const financePlanViews = ["Budget", "Cash flow", "Wealth"] as const;
export const financeAssistantViews = ["For you", "Conversation", "Activity"] as const;

export type FinanceDestination =
  | { family: "finances"; section: "overview"; review?: string }
  | { family: "finances"; section: "chat"; message?: string }
  | { family: "finances"; section: "accounts"; accountSearch?: string }
  | {
      family: "finances";
      section: "spending";
      period?: (typeof financePeriods)[number];
      mode?: (typeof financeSpendingModes)[number];
    }
  | { family: "finances"; section: "plan"; view?: (typeof financePlanViews)[number] }
  | { family: "finances"; section: "assistant"; view?: (typeof financeAssistantViews)[number] }
  | { family: "finances"; section: "transactions"; transactionId?: string };

export type FinanceSection = FinanceDestination["section"];

const oneOf = <T extends string>(set: readonly T[], value: string | undefined) =>
  value === undefined || set.some((candidate) => candidate === value);

type Read<K extends string> = Partial<Record<K, string>>;

function section<K extends string>(
  params: URLSearchParams,
  keys: readonly K[],
  build: (values: Read<K>) => FamilyParse<FinanceDestination>,
): FamilyParse<FinanceDestination> {
  const read = readKeys(params, keys);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  return build(read.one);
}

function withOptional<D extends FinanceDestination, K extends string>(
  base: D,
  key: K,
  value: string | undefined,
): FamilyParse<FinanceDestination> {
  return valid(value === undefined ? base : { ...base, [key]: value });
}

export function parseFinanceDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<FinanceDestination> | undefined {
  if (path === "/finances/review" || path.startsWith("/finances/review/"))
    return parseLegacyReview(params, "finances", (review) => ({
      family: "finances",
      section: "overview",
      review,
    }));
  switch (path) {
    case "/finances":
    case "/finances/overview":
      return section(params, ["review"], ({ review }) =>
        review !== undefined && !isToken(review)
          ? invalid("malformed-value")
          : withOptional({ family: "finances", section: "overview" }, "review", review),
      );
    case "/finances/chat":
      return section(params, ["message"], ({ message }) =>
        message !== undefined && !isId(message)
          ? invalid("malformed-id")
          : withOptional({ family: "finances", section: "chat" }, "message", message),
      );
    case "/finances/accounts":
      return section(params, ["accountSearch"], ({ accountSearch }) =>
        withOptional({ family: "finances", section: "accounts" }, "accountSearch", accountSearch),
      );
    case "/finances/spending":
      return section(params, ["period", "mode"], ({ period, mode }) => {
        if (!oneOf(financePeriods, period) || !oneOf(financeSpendingModes, mode))
          return invalid("malformed-value");
        return valid({
          family: "finances",
          section: "spending",
          ...(period === undefined ? {} : { period: period as (typeof financePeriods)[number] }),
          ...(mode === undefined ? {} : { mode: mode as (typeof financeSpendingModes)[number] }),
        });
      });
    case "/finances/plan":
      return section(params, ["view"], ({ view }) =>
        oneOf(financePlanViews, view)
          ? withOptional({ family: "finances", section: "plan" }, "view", view)
          : invalid("malformed-value"),
      );
    case "/finances/budgets":
      return section<never>(params, [], () => valid({ family: "finances", section: "plan" }));
    case "/finances/assistant":
      return section(params, ["view"], ({ view }) =>
        oneOf(financeAssistantViews, view)
          ? withOptional({ family: "finances", section: "assistant" }, "view", view)
          : invalid("malformed-value"),
      );
    case "/finances/transactions":
      return section(params, ["transactionId"], ({ transactionId }) =>
        transactionId !== undefined && !isId(transactionId)
          ? invalid("malformed-id")
          : withOptional(
              { family: "finances", section: "transactions" },
              "transactionId",
              transactionId,
            ),
      );
    default:
      return path.startsWith("/finances/") ? unmodeled() : undefined;
  }
}

export function financeDestinationHref(destination: FinanceDestination): string {
  switch (destination.section) {
    case "overview":
      return href("/finances", [["review", destination.review]]);
    case "chat":
      return href("/finances/chat", [["message", destination.message]]);
    case "accounts":
      return href("/finances/accounts", [["accountSearch", destination.accountSearch]]);
    case "spending":
      return href("/finances/spending", [
        ["period", destination.period],
        ["mode", destination.mode],
      ]);
    case "plan":
      return href("/finances/plan", [["view", destination.view]]);
    case "assistant":
      return href("/finances/assistant", [["view", destination.view]]);
    case "transactions":
      return href("/finances/transactions", [["transactionId", destination.transactionId]]);
  }
}

/** Old finance-action links did not distinguish approval and question IDs. */
export function financeActionTarget(review: string | undefined) {
  if (typeof review !== "string") return undefined;
  const [token, id, ...rest] = review.split(":");
  if (!id || !isId(id) || rest.length) return undefined;
  if (token === "finance-action") return { approvalId: id, questionId: id };
  if (token === "finance-question") return { questionId: id };
  if (token === "finance-approval") return { approvalId: id };
  return undefined;
}
