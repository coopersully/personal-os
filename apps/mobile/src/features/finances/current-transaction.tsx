import type { FinanceTransaction } from "@personal-os/domain";
import { Action } from "../../components/forms/form-rows";
import { formatMoney } from "./presentation";
import { activeAllocations } from "./splits";
import { Card, Copy, Section } from "./ui";

/** Keep the newer record and the unsaved fields separate until the user compares them. */
export function CurrentTransaction({
  record,
  pending,
  accept,
}: {
  record: FinanceTransaction;
  pending: boolean;
  accept: () => void;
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
        <Copy>
          {parts.length > 1
            ? `Split in ${parts.length} parts. The saved split will stay in place.`
            : (record.category ?? "Uncategorized")}
        </Copy>
        <Copy>Saved note · {record.notes || "None"}</Copy>
        <Action label="Keep my edits on this version" disabled={pending} onPress={accept} />
      </Card>
    </Section>
  );
}
