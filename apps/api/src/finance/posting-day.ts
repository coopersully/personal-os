import { financeTransactions } from "@personal-os/database";
import { sql } from "drizzle-orm";

/** SQL counterpart to financeSpendingLocalDate. Apply before limiting a
 * query: a UTC timestamp can post in a different local month. */
export function financePostingDay(timezone: string) {
  const date = financeTransactions.transactionDate;
  return sql<string>`CASE WHEN ${date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    THEN ${date}
    WHEN ${date} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' AND pg_input_is_valid(${date}, 'timestamp with time zone') THEN to_char(${date}::timestamptz AT TIME ZONE ${timezone}, 'YYYY-MM-DD') END`;
}
