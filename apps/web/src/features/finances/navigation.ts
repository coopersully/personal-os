export type FinanceSection =
  | "messages"
  | "chat"
  | "automations"
  | "activity"
  | "accounts"
  | "budgets"
  | "cashflow"
  | "health"
  | "imports"
  | "overview"
  | "plan"
  | "wealth"
  | "setup"
  | "decisions"
  | "review"
  | "subscriptions"
  | "transactions"
  | "spending";

export function financeSectionFromPath(pathname: string): FinanceSection {
  const section = pathname.split("/")[2];
  if (section === "budgets") return "plan";
  if (section === "reviews") return "overview";
  return (
    [
      "messages",
      "chat",
      "automations",
      "activity",
      "decisions",
      "accounts",
      "budgets",
      "cashflow",
      "health",
      "imports",
      "overview",
      "plan",
      "wealth",
      "setup",
      "review",
      "subscriptions",
      "transactions",
      "spending",
    ] as const
  ).some((item) => item === section)
    ? (section as FinanceSection)
    : "overview";
}
