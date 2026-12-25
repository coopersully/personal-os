import { type Database, financeRecurringObligations } from "@personal-os/database";
import { type CloudCost, type CloudProvider, icloudPlans } from "@personal-os/domain";
import { and, eq, inArray, or, sql } from "drizzle-orm";

/** How each provider is written on a statement. Apple bills everything under one name. */
const names: Record<CloudProvider, RegExp> = {
  dropbox: /dropbox/i,
  google: /google\W*(one|storage)\b/i,
  icloud: /icloud|apple/i,
};
/** Apple's monthly prices in the US, for `icloudPlans` in the same order. The first is free. */
const icloudCents = [0, 99, 299, 999, 2999, 5999];
/** The highest US sales tax there is on digital services, with a little room. */
const TAX = 1.12;

type Account = {
  id: string;
  provider: CloudProvider;
  totalBytes: number | null;
  totalIsGuess: boolean;
};

/** What each account costs, from the person's own repeating charges. Unsure means left out. */
export async function cloudCosts(
  db: Database,
  userId: string,
  accounts: readonly Account[],
  today: string,
): Promise<Map<string, CloudCost>> {
  if (!accounts.length) return new Map();
  const { merchant, displayName, status, cadence } = financeRecurringObligations;
  const charges = (
    await db
      .select()
      .from(financeRecurringObligations)
      .where(
        and(
          eq(financeRecurringObligations.userId, userId),
          inArray(status, ["active", "needs_review"]),
          inArray(cadence, ["monthly", "yearly"]),
          or(
            ...[merchant, displayName].map(
              (name) => sql`${name} ~* 'dropbox|google|icloud|apple'`,
            ),
          ),
        ),
      )
  ).filter(({ cadence, lastObservedDate }) => {
    if (!lastObservedDate) return false;
    const days = (Date.parse(today) - Date.parse(lastObservedDate)) / 86_400_000;
    // A charge that stopped coming is a plan that ended.
    return days <= (cadence === "monthly" ? 45 : 400);
  });
  const costs = new Map<string, CloudCost>();
  for (const { id, provider, totalBytes, totalIsGuess } of accounts) {
    // Two accounts at one provider can't be told apart on a statement.
    if (accounts.filter((account) => account.provider === provider).length > 1) continue;
    let matches = charges.filter((charge) =>
      names[provider].test(`${charge.merchant} ${charge.displayName}`),
    );
    if (provider === "icloud") {
      const named = matches.filter((charge) =>
        /icloud/i.test(`${charge.merchant} ${charge.displayName}`),
      );
      const price = icloudCents[icloudPlans.findIndex((plan) => plan === totalBytes)] ?? 0;
      matches = named.length
        ? named
        : totalIsGuess
          ? []
          : matches.filter(
              ({ expectedAmount }) => expectedAmount >= price && expectedAmount <= price * TAX,
            );
    }
    const [charge] = matches;
    if (matches.length === 1 && charge && charge.expectedAmount > 0)
      costs.set(id, {
        amountCents: charge.expectedAmount,
        currency: charge.sourceCurrencyCode ?? "USD",
        cadence: charge.cadence as CloudCost["cadence"],
      });
  }
  return costs;
}
