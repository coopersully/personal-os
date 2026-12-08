import type { FinanceExport } from "@personal-os/domain";
import { useRef, useState } from "react";
import { toast } from "sonner-native";
import { useFinance } from "./data";
import { canShareFiles, shareCsv } from "./finance-files";
import { localToday } from "./mutations";
import { Heading } from "./pieces";
import { recordsCsv, transactionsCsv } from "./transaction-csv";
import { Card, FinanceRow } from "./ui";

type Part = "transactions" | "accounts" | "budgets" | "categories" | "recurring";

const parts: { part: Part; title: string; noun: [string, string] }[] = [
  { part: "transactions", title: "Transactions", noun: ["transaction", "transactions"] },
  { part: "accounts", title: "Accounts", noun: ["account", "accounts"] },
  { part: "budgets", title: "Budget plan", noun: ["budget", "budgets"] },
  { part: "categories", title: "Categories", noun: ["category", "categories"] },
  { part: "recurring", title: "Bills and income", noun: ["item", "items"] },
];

function rowsOf(data: FinanceExport, part: Part): readonly object[] {
  if (part === "recurring") return [...data.recurringObligations, ...data.incomeStreams];
  return data[part];
}

/**
 * Settings › Your data: each part of the Finance record as its own CSV, handed to the share
 * sheet and kept nowhere else. Transactions use the same columns as the Spending export.
 */
export function FinanceDataExport() {
  const { api, owner, timezone } = useFinance();
  const [pending, setPending] = useState<Part | null>(null);
  const lock = useRef(false);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  if (!canShareFiles()) return null;

  async function run(part: Part, title: string, noun: [string, string]) {
    if (lock.current) return;
    lock.current = true;
    setPending(part);
    const started = owner;
    const id = toast.loading(`Preparing ${title.toLowerCase()}…`);
    try {
      const data = await api.exportFinanceData();
      // A switched account must never share the previous account's records.
      if (currentOwner.current !== started) return void toast.dismiss(id);
      const rows = rowsOf(data, part);
      if (rows.length === 0) return void toast.info(`No ${noun[1]} to export yet.`, { id });
      const day = timezone ? localToday(timezone) : data.asOf.slice(0, 10);
      const csv = part === "transactions" ? transactionsCsv(data.transactions) : recordsCsv(rows);
      const outcome = await shareCsv(`nohmi-${part}-${day}.csv`, csv);
      if (outcome === "dismissed") toast.info("Export cancelled. Nothing was saved.", { id });
      else
        toast.success(`Exported ${rows.length} ${rows.length === 1 ? noun[0] : noun[1]}`, { id });
    } catch {
      toast.error(`Couldn’t export ${title.toLowerCase()}. Nothing was saved.`, { id });
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  return (
    <>
      <Heading title="Your data" />
      <Card rows>
        {parts.map(({ part, title, noun }) => (
          <FinanceRow
            key={part}
            title={`Export ${title.toLowerCase()}`}
            subtitle={pending === part ? "Preparing…" : "CSV file"}
            icon="archive"
            accessibilityHint="Opens the share sheet with a CSV file"
            onPress={pending ? undefined : () => void run(part, title, noun)}
          />
        ))}
      </Card>
    </>
  );
}
