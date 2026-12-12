import {
  type FinanceAccount,
  type FinanceQuestion,
  financeReimbursementQuestionAnswerSchema,
  isExpectedAnswerValue,
} from "@personal-os/domain";

type Field = FinanceQuestion["expectedAnswer"][number];
export type FinanceAnswerDraft = Record<string, string | null>;

export const isAccountAnswer = (field: Field) =>
  field.name === "payAccountId" || field.name === "accountId";
export const financeAnswerLabel = (field: Field) =>
  field.name === "payAccountId"
    ? "Pay account"
    : field.name === "accountId"
      ? "Account"
      : field.name
          .replace(/([A-Z])/gu, " $1")
          .replace(/^./u, (letter) => letter.toUpperCase())
          .replace(/ Id$/u, " ID");

export function financeAnswerOptions(
  question: FinanceQuestion,
  field: Field,
  accounts: FinanceAccount[] = [],
) {
  if (isAccountAnswer(field))
    return accounts
      .map((account) => ({
        value: account.id,
        label: [
          account.name,
          account.institution,
          account.accountMask ? `••${account.accountMask}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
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

function parseValue(field: Field, raw: string | null): unknown {
  if (raw === null) return null;
  if (field.type === "string") return raw.trim();
  if (field.type === "number")
    return /^[+-]?(?:\d+\.?\d*|\.\d+)$/u.test(raw.trim()) ? Number(raw) : undefined;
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
