import { idSchema } from "@personal-os/domain";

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
    fields: { period: ["today", "week", "month", "custom"], mode: ["Summary", "Transactions"] },
  },
  "/finances/plan": { fields: { view: ["Budget", "Cash flow", "Wealth"] } },
  // `transactionId` attaches a transaction to the next message (a transaction's "Message nohmi").
  "/finances/assistant": {
    fields: { view: ["For you", "Conversation", "Activity"], transactionId: "id" },
  },
  // `message` is the referenced source message the transcript opens at.
  "/finances/chat": { fields: { message: "id" } },
  // Only the single-transaction link (search, association file, server work) is Expo's; the
  // ledger itself, with its filters, imports and checks, stays with the compatibility renderer.
  "/finances/transactions": { fields: { transactionId: "id" }, required: ["transactionId"] },
};

const accepts = (field: Field | undefined, value: string) =>
  field === true ||
  (field === "id" ? idSchema.safeParse(value).success : !!field && field.includes(value));

export function isExpoFinanceRoute(path: string, search: string) {
  const view = views[path];
  if (!view) return false;
  const params = new URLSearchParams(search);
  return (
    (view.required ?? []).every((field) => params.has(field)) &&
    [...params].every(
      ([field, value]) => params.getAll(field).length === 1 && accepts(view.fields[field], value),
    )
  );
}
