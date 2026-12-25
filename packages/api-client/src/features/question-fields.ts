import {
  byDisplayName,
  type FinanceAccount,
  type FinanceQuestion,
  financeReimbursementQuestionAnswerSchema,
  isExpectedAnswerValue,
} from "@personal-os/domain";

type Field = FinanceQuestion["expectedAnswer"][number];
export type FinanceAnswerDraft = Record<string, string | null>;

export const isAccountAnswer = (field: Field) =>
  field.name === "payAccountId" || field.name === "accountId";
export function financeAnswerLabel(field: Field, question?: FinanceQuestion) {
  const context = question?.reimbursement;
  if (context) {
    const row = context.claims.find((item) => item.id === field.name);
    if (row)
      return `Amount for ${row.description} · ${money(row.remainingCents, context.currencyCode)} outstanding`;
    if (field.name === "decision") return "Reimbursement";
    if (field.name === "amount") return `Amount owed (${context.currencyCode})`;
    if (field.name === "rationale") return "Reason";
  }
  return field.name === "payAccountId"
    ? "Pay account"
    : field.name === "accountId"
      ? "Account"
      : field.name
          .replace(/([A-Z])/gu, " $1")
          .replace(/^./u, (letter) => letter.toUpperCase())
          .replace(/ Id$/u, " ID");
}

export function financeAnswerOptions(
  question: FinanceQuestion,
  field: Field,
  accounts: FinanceAccount[] = [],
) {
  if (question.reimbursement && field.name === "decision")
    return field.choices?.map((value) => ({ value, label: decisionLabels[value] ?? value }));
  if (isAccountAnswer(field)) {
    const options = accounts.map((account) => ({
      value: account.id,
      label: [
        account.name,
        account.institution,
        account.accountMask ? `••${account.accountMask}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }));
    return byDisplayName(
      options,
      (option) => option.label,
      (option) => option.value,
    );
  }
  if (field.type === "boolean")
    return [
      { label: "Yes", value: "true" },
      { label: "No", value: "false" },
    ];
  if (field.type !== "string") return undefined;
  if (field.choices?.length)
    return field.choices.map((value) => ({
      value,
      label:
        question.choices.find((item) => item.value === value)?.label ?? value.replaceAll("_", " "),
    }));
  return question.expectedAnswer.length === 1 && question.choices.length
    ? question.choices
    : undefined;
}

/** A comma is only ever thousands grouping: "12,50" stays as typed, so it is refused. */
function ungrouped(value: string) {
  const text = value.trim();
  return /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/u.test(text) ? text.replaceAll(",", "") : text;
}
function parseValue(field: Field, raw: string | null): unknown {
  if (raw === null) return null;
  if (field.type === "string") return raw.trim();
  if (field.type === "number") {
    const text = ungrouped(raw);
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(text) ? Number(text) : undefined;
  }
  if (field.type === "string_array") return raw.split(",").map((part) => part.trim());
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** Only send the named fields that the current question can accept. */
export function encodeFinanceAnswer(
  question: FinanceQuestion,
  draft: FinanceAnswerDraft,
  accounts?: FinanceAccount[],
) {
  if (!question.revision || question.resolution || !question.expectedAnswer.length)
    return undefined;
  if (reimbursementDecision(question)) return encodeReimbursement(question, draft);
  const fields = new Map<string, unknown>();
  for (const field of question.expectedAnswer) {
    const raw = draft[field.name];
    if (raw === undefined || raw?.trim() === "") {
      if (field.required) return undefined;
      continue;
    }
    const value = parseValue(field, raw);
    if (!isExpectedAnswerValue(field, value)) return undefined;
    const options = financeAnswerOptions(question, field, accounts);
    if (raw !== null && options && !options.some((option) => option.value === raw))
      return undefined;
    if (
      question.actionKind === "reimbursement" &&
      field.name === "answer" &&
      !financeReimbursementQuestionAnswerSchema.safeParse(value).success
    )
      return undefined;
    fields.set(field.name, value);
  }
  const answer = JSON.stringify(Object.fromEntries(fields));
  return fields.size && answer.length <= 4000 ? answer : undefined;
}

const reimbursementDecision = (question: FinanceQuestion) =>
  question.actionKind === "reimbursement" &&
  question.expectedAnswer?.some((field) => field.name === "answer" && field.type === "object");
const decisionLabels: Record<string, string> = {
  entirely_personal: "Entirely personal",
  reimbursable: "Someone owes me",
  not_reimbursement: "Not a reimbursement",
  match: "Match to expenses",
};
/** Only show controls for the chosen branch. The opaque candidate never becomes
 * editable text. A missing compatible read must not fall back to raw JSON. */
export function financeAnswerFields(question: FinanceQuestion, draft: FinanceAnswerDraft): Field[] {
  if (!reimbursementDecision(question)) return question.expectedAnswer ?? [];
  const context = question.reimbursement;
  if (!context) return [];
  const field = (name: string, type: Field["type"] = "string", required = true): Field => ({
    name,
    type,
    required,
    nullable: false,
  });
  const choices =
    context.kind === "expense"
      ? ["entirely_personal", "reimbursable"]
      : context.claims.length
        ? ["not_reimbursement", "match"]
        : ["not_reimbursement"];
  const fields: Field[] = [{ ...field("decision"), choices }];
  if (context.kind === "expense") {
    if (draft.decision === "reimbursable")
      fields.push(field("amount", "number"), field("payer", "string", false), {
        ...field("dueDate", "string", false),
        example: "YYYY-MM-DD",
      });
    if (draft.decision === "entirely_personal" || draft.decision === "reimbursable")
      fields.push(field("rationale"));
  } else if (draft.decision === "match") {
    for (const row of context.claims) fields.push(field(row.id, "number", false));
  }
  return fields;
}
function amountCents(value: string | null | undefined) {
  const text = ungrouped(value ?? "");
  if (!/^\d+(?:\.\d{1,2})?$/u.test(text)) return undefined;
  const amount = Math.round(Number(text) * 100);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : undefined;
}
const money = (amount: number, currency: string) => `${currency} ${(amount / 100).toFixed(2)}`;
export function financeReimbursementDescription(question: FinanceQuestion) {
  const context = question.reimbursement;
  return context
    ? `${context.description} · ${money(context.availableCents, context.currencyCode)}${context.kind === "credit" ? " left to match" : ""}`
    : null;
}
function encodeReimbursement(question: FinanceQuestion, draft: FinanceAnswerDraft) {
  const context = question.reimbursement;
  if (!context) return undefined;
  const kind = draft.decision;
  let answer: unknown;
  if (context.kind === "expense") {
    const rationale = draft.rationale?.trim();
    if (kind === "entirely_personal") answer = { kind, rationale };
    else if (kind === "reimbursable") {
      const cents = amountCents(draft.amount);
      if (!cents || cents > context.availableCents) return undefined;
      answer = {
        kind,
        rationale,
        amount: cents / 100,
        payer: draft.payer?.trim() || null,
        dueDate: draft.dueDate?.trim() || null,
      };
    }
  } else if (kind === "not_reimbursement") answer = { kind };
  else if (kind === "match") {
    const matches = [];
    let remaining = context.availableCents;
    for (const row of context.claims) {
      const raw = draft[row.id];
      if (!raw?.trim()) continue;
      const cents = amountCents(raw);
      if (!cents || cents > row.remainingCents || cents > remaining) return undefined;
      remaining -= cents;
      matches.push({ reimbursementId: row.id, amount: cents / 100 });
    }
    answer = { kind, matches };
  }
  const parsed = financeReimbursementQuestionAnswerSchema.safeParse(answer);
  return parsed.success ? JSON.stringify({ answer: parsed.data }) : undefined;
}
