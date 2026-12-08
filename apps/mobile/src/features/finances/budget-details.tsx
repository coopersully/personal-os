import { categoryIcon } from "./category-presentation";
import { useFinanceRead } from "./data";
import { EmptyRegion, Heading, TransactionGlyph } from "./pieces";
import { financeLabel, formatMoney } from "./presentation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

/** The plan as it was written: why, what each dollar is for, and what it assumes. */
export function BudgetDetails() {
  const query = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const budget = query.data?.data;
  return (
    <FinanceScreen title="Plan details">
      <ReadState query={query}>
        {budget ? (
          <>
            <Copy>{budget.rationale}</Copy>
            <Heading title="Where it goes" />
            <Card rows>
              {budget.allocations.map((item) => (
                <FinanceRow
                  key={item.key}
                  title={item.description ?? item.key}
                  subtitle={financeLabel(item.kind)}
                  value={formatMoney(item.amount, "USD")}
                  centered
                  leading={
                    <TransactionGlyph
                      icon={
                        item.kind === "spending"
                          ? categoryIcon(
                              `${item.legacyCategory ?? item.key} ${item.description ?? ""}`,
                            )
                          : item.kind === "goal"
                            ? "target"
                            : "wallet"
                      }
                    />
                  }
                />
              ))}
            </Card>
            <Heading title="Where it comes from" />
            <Card rows>
              {budget.resources.map((item) => (
                <FinanceRow
                  key={item.key}
                  title={item.description ?? item.key}
                  subtitle={financeLabel(item.kind)}
                  value={formatMoney(item.amount, "USD")}
                  centered
                  leading={<TransactionGlyph icon="wallet" />}
                />
              ))}
            </Card>
            {budget.assumptions.length > 0 && (
              <>
                <Heading title="Assumptions" />
                <Card>
                  {budget.assumptions.map((item, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: immutable text occurrences have no identity or local state; duplicate assumptions must stay visible.
                    <Copy key={`${index}:${item}`}>{item}</Copy>
                  ))}
                </Card>
              </>
            )}
          </>
        ) : (
          <EmptyRegion>No plan yet.</EmptyRegion>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
