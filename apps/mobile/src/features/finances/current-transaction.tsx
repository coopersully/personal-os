import type { FinanceTransaction } from "@personal-os/domain";
import { Action } from "../../components/forms/form-rows";
import { categoryLabel } from "./category-presentation";
import { formatMoney } from "./presentation";
import { activeAllocations } from "./splits";
import { Card, Copy, Section } from "./ui";

/** Keep the newer record and the unsaved fields separate until the user compares them. */
export function CurrentTransaction({
  record,
  pending,
  accept,
  splitCategories,
}: {
  record: FinanceTransaction;
  pending: boolean;
  accept: () => void;
  splitCategories?: ReadonlyMap<string, string>;
}) {
  const parts = activeAllocations(record);
  return (
    <Section title="Latest saved transaction">
      <Card>
        <Copy>
          {record.merchant} · {record.date} ·{" "}
          {record.currencyCode
            ? formatMoney(record.amount, record.currencyCode)
            : "Currency unknown"}
        </Copy>
        {splitCategories && parts.length ? (
          parts.map((part) => {
            const category = splitCategories.get(part.categoryId);
            return (
              <Copy key={part.id}>
                {category ? categoryLabel(category) : "Category unavailable"} ·{" "}
                {formatMoney(part.amount, record.currencyCode)} ·{" "}
                {part.treatment === "personal" ? "Mine" : "Reimbursable"}
              </Copy>
            );
          })
        ) : (
          <Copy>
            {parts.length > 1
              ? `Split in ${parts.length} parts. The saved split will stay in place.`
              : (record.category ?? "Uncategorized")}
          </Copy>
        )}
        <Copy>Saved note · {record.notes || "None"}</Copy>
        {splitCategories && (
          <Copy>
            {record.pending
              ? "Pending transactions can’t be split."
              : "Saving your draft will replace the saved breakdown."}
          </Copy>
        )}
        <Action label="Keep my edits on this version" disabled={pending} onPress={accept} />
      </Card>
    </Section>
  );
}
