import { type Database, financeTransactions, users } from "@personal-os/database";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { eq, getTableColumns, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

/** SQL counterpart to financeSpendingLocalDate. Apply before limiting a
 * query: a UTC timestamp can post in a different local month. */
export function financePostingDay(
  timezone: string | SQL<string>,
  date: SQLWrapper = financeTransactions.transactionDate,
) {
  return sql<string>`CASE WHEN ${date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    THEN ${date}
    WHEN ${date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' AND pg_input_is_valid(${date}, 'timestamp with time zone') THEN to_char(${date}::timestamptz AT TIME ZONE ${timezone}, 'YYYY-MM-DD') END`;
}

/** For owner-scoped queries without an already loaded timezone. The uncorrelated
 * subquery reads the zone once within the same statement snapshot. */
export function ownerPostingDay(userId: string, date?: SQLWrapper) {
  return financePostingDay(
    sql<string>`(select ${users.planningTimezone} from ${users} where ${users.id}=${userId})`,
    date,
  );
}
/** The owner's planning-timezone date at `at`. */
export async function readFinancePlanningDate(
  tx: Pick<Database, "select">,
  userId: string,
  at: Date,
) {
  const [user] = await tx
    .select({ timezone: users.planningTimezone })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) throw new AppError("not_found", "Account not found.");
  return localDateToIso(localDateAt(at, user.timezone));
}

/** Select for calendar arithmetic and the public date-only transaction contract.
 * Source revisions, the bank timestamp and raw evidence are never rewritten. */
export function ownerTransactionColumns(userId: string) {
  return { ...getTableColumns(financeTransactions), transactionDate: ownerPostingDay(userId) };
}
