import {
  byDisplayName,
  type FinanceAccount,
  type FinanceTransaction,
  financeAccountEligibleForPreference,
} from "@personal-os/domain";
import type { ReactNode } from "react";
import { ActionButton as ShadcnButton } from "@/components/action-button";
import {
  ResponsiveDialogBody,
  ResponsiveDialog as ShadcnDialog,
  ResponsiveDialogContent as ShadcnDialogContent,
  ResponsiveDialogDescription as ShadcnDialogDescription,
  ResponsiveDialogHeader as ShadcnDialogHeader,
  ResponsiveDialogTitle as ShadcnDialogTitle,
} from "@/components/responsive-dialog";
import {
  Field as ShadcnField,
  FieldGroup as ShadcnFieldGroup,
  FieldLabel as ShadcnFieldLabel,
} from "@/components/settings-field";
import { Checkbox as ShadcnCheckbox } from "@/components/ui/checkbox";
import { financeAccountPreferenceKeys } from "./account-preferences";
import { BankAccount } from "./bank-account";
import { formatMoney } from "./format";

export function AccountScopeDialog({
  disabled,
  feedback,
  onReset,
  accounts,
  onChange,
  onOpenChange,
  scope,
  selectedIds,
  savedIds,
  transactions,
  viewOnly = false,
}: {
  disabled: boolean;
  feedback: ReactNode;
  onReset: (scope: "spend" | "cash" | "investments") => void;
  accounts: FinanceAccount[];
  onChange: (scope: "spend" | "cash" | "investments", id: string, checked: boolean) => void;
  onOpenChange: (open: boolean) => void;
  scope: "spend" | "cash" | "investments" | null;
  selectedIds: string[];
  savedIds?: string[] | null | undefined;
  transactions?: FinanceTransaction[];
  viewOnly?: boolean;
}) {
  if (!scope) return null;
  const eligible = byDisplayName(accounts, (account) => account.name).filter((account) =>
    financeAccountEligibleForPreference(account.kind, financeAccountPreferenceKeys[scope]),
  );
  const accountName = (id: string) =>
    accounts.find((account) => account.id === id)?.name ?? "Unavailable account";
  const invalid = (savedIds ?? []).filter((id) => !eligible.some((account) => account.id === id));
  const title = viewOnly
    ? `${scope === "spend" ? "Spending" : scope === "cash" ? "Cash" : "Investment"} account view selections`
    : scope === "spend"
      ? "Accounts included in spending"
      : `Accounts included in ${scope ?? ""}`;
  const month = new Date().toISOString().slice(0, 7);
  return (
    <ShadcnDialog onOpenChange={onOpenChange} open={scope !== null}>
      <ShadcnDialogContent data-finance-dialog data-finance-size="default">
        <ShadcnDialogHeader>
          <ShadcnDialogTitle>{title}</ShadcnDialogTitle>
          <ShadcnDialogDescription>
            {viewOnly
              ? "These saved display selections do not change the financial position totals shown here, planning inclusion, or account meanings. "
              : "Selections are saved to your Finance workspace across devices. "}
            Use all eligible accounts includes newly added accounts; unchecking every account
            selects none.
          </ShadcnDialogDescription>
        </ShadcnDialogHeader>
        <ResponsiveDialogBody>
          {feedback}
          {invalid.length > 0 && (
            <p className="text-sm">
              No longer eligible for this view:{" "}
              {byDisplayName(invalid, accountName).map(accountName).join(", ")}. Saving your
              selection will remove these choices.
            </p>
          )}
          <ShadcnButton
            type="button"
            variant="secondary"
            disabled={disabled}
            onClick={() => onReset(scope)}
          >
            Use all eligible accounts
          </ShadcnButton>
          <ShadcnFieldGroup>
            {eligible.map((account) => {
              const value =
                scope === "spend"
                  ? (transactions ?? [])
                      .filter(
                        (item) =>
                          item.accountId === account.id &&
                          item.direction === "expense" &&
                          item.date.startsWith(month),
                      )
                      .reduce((sum, item) => sum + item.amount, 0)
                  : (account.balance ?? 0);
              return (
                <ShadcnField key={account.id} orientation="horizontal">
                  <ShadcnCheckbox
                    aria-label={account.name}
                    disabled={disabled}
                    checked={selectedIds.includes(account.id)}
                    id={`scope-${scope}-${account.id}`}
                    onCheckedChange={(checked) => onChange(scope, account.id, checked === true)}
                  />
                  <ShadcnFieldLabel htmlFor={`scope-${scope}-${account.id}`}>
                    <BankAccount account={account} />
                    {viewOnly ? null : ` · ${formatMoney(value)}`}
                  </ShadcnFieldLabel>
                </ShadcnField>
              );
            })}
          </ShadcnFieldGroup>
        </ResponsiveDialogBody>
      </ShadcnDialogContent>
    </ShadcnDialog>
  );
}
