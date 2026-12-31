import type { WorkspaceSettings } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { byDisplayName } from "../../lib/display-order";
import { useSettingsAction } from "../settings/data";
import {
  choiceLabel,
  choices,
  chosenOption,
  labels,
} from "../settings/workspace-preference-options";
import { Action, Choice, confirm, Group, ToggleRow } from "../tasks/ui";
import { useFinance, useFinanceRead } from "./data";
import { leaveFinanceSetup } from "./setup-navigation";
import { Hint, Lead, Page } from "./setup-pieces";

export type DisplayStep = "transactions" | "spending";
type Props = { kind: DisplayStep; step: number; back: () => void; next: () => void };
type Settings = WorkspaceSettings<"finances">;
type Preferences = Settings["preferences"];
const fields = {
  transactions: ["financeTransactionView", "financeTransactionGroup", "financeManualVisibility"],
  spending: [
    "financeSpendingView",
    "financeSpendingGrouping",
    "financeSpendingPeriod",
    "financeSpendingBasis",
    "financeSpendingSubtractRefunds",
    "financeSpendingIncludePending",
    "financeSpendingIncludeUncategorized",
  ],
} as const;
export const displayTitles = {
  transactions: "Transaction preferences",
  spending: "Spending preferences",
};
export function DisplayQuestion(props: Props) {
  const read = useFinanceRead(["setup-display"], (api) => api.getWorkspaceSettings("finances"));
  if (!read.data)
    return (
      <Page
        step={props.step}
        title={displayTitles[props.kind]}
        back={props.back}
        backLabel="Back"
        secondary={leaveFinanceSetup}
        secondaryLabel="Finish later"
        next={() => void read.refetch()}
        nextLabel="Retry"
        disabled={read.isPending}
      >
        <Hint>{read.isPending ? "Loading preferences…" : "Couldn’t load preferences."}</Hint>
      </Page>
    );
  return <DisplayForm {...props} initial={read.data} />;
}
function DisplayForm({ kind, step, back, next, initial }: Props & { initial: Settings }) {
  const [base, setBase] = useState(initial);
  const [patch, setPatch] = useState<Partial<Preferences>>({});
  const [failed, setFailed] = useState(false);
  const dirty = Object.keys(patch).length > 0;
  const action = useSettingsAction();
  const cache = useQueryClient();
  const { owner } = useFinance();
  useDirtyDismiss(dirty, action.pending);
  const accounts = useFinanceRead(
    ["accounts"],
    (api) => api.listFinanceAccounts(),
    kind === "spending",
  );
  const draft = { ...base.preferences, ...patch };
  const change = (key: keyof Preferences, value: unknown) =>
    setPatch((prev) => ({ ...prev, [key]: value }));
  const save = async () => {
    if (!dirty) return next();
    const result = await action.run(
      async (api) => {
        const updated = await api.updateWorkspaceSettings("finances", {
          expectedRevision: base.revision,
          preferences: patch,
        });
        cache.setQueryData(["finances", owner, "setup-display"], updated);
        void cache.invalidateQueries({ queryKey: ["settings"] });
        void cache.invalidateQueries({ queryKey: ["finances", owner] });
      },
      "Preferences saved",
      "Saving preferences…",
    );
    if (result.ok) next();
    else setFailed(true);
  };
  const disabled = action.pending || failed;
  return (
    <Page
      step={step}
      title={displayTitles[kind]}
      back={() => {
        if (action.pending) return;
        if (dirty)
          confirm(
            "Discard preference changes?",
            "Your unsaved preferences will be lost.",
            back,
            true,
          );
        else back();
      }}
      backLabel="Back"
      secondary={leaveFinanceSetup}
      secondaryLabel="Finish later"
      next={() => void save()}
      nextLabel={dirty ? "Save and continue" : "Continue"}
      disabled={disabled}
    >
      <Lead>
        {kind === "transactions"
          ? "How should your charges be listed?"
          : "How should your spending be shown?"}
      </Lead>
      <Hint>
        {kind === "transactions"
          ? "This only changes how the list of charges looks. Keep what’s here if you’re not sure; you can change it any time."
          : "Pick which view opens first and what counts in the total. Pending means the bank hasn’t finished a charge yet. Keep what’s here if you’re not sure."}
      </Hint>
      <Group>
        {fields[kind].map((key) => {
          const value = draft[key];
          return typeof value === "boolean" ? (
            <ToggleRow
              key={key}
              label={labels[key] ?? key}
              value={value}
              disabled={disabled}
              onChange={(v) => change(key, v)}
            />
          ) : (
            <Choice
              key={key}
              stacked
              label={labels[key] ?? key}
              value={chosenOption(key, String(value))}
              disabled={disabled}
              options={(choices[key] ?? []).map((value) => ({
                value,
                label: choiceLabel(key, value),
              }))}
              onChange={(v) => change(key, v)}
            />
          );
        })}
      </Group>
      {kind === "spending" && (
        <Group>
          <ToggleRow
            label="Include all eligible accounts"
            value={draft.spendAccountIds === null}
            disabled={disabled || !accounts.data}
            onChange={(v) => change("spendAccountIds", v ? null : [])}
          />
          {draft.spendAccountIds !== null &&
            byDisplayName(accounts.data?.accounts, (a) => a.name).map((a) => (
              <ToggleRow
                key={a.id}
                label={a.name}
                value={draft.spendAccountIds?.includes(a.id) ?? false}
                disabled={disabled}
                onChange={(v) =>
                  change(
                    "spendAccountIds",
                    v
                      ? [...(draft.spendAccountIds ?? []), a.id]
                      : draft.spendAccountIds?.filter((id) => id !== a.id),
                  )
                }
              />
            ))}
          {accounts.isError && (
            <Action label="Retry loading accounts" onPress={() => void accounts.refetch()} />
          )}
        </Group>
      )}
      {failed && (
        <Action
          label="Reload preferences"
          onPress={() =>
            void action.run(async (api) => {
              const fresh = await api.getWorkspaceSettings("finances");
              cache.setQueryData(["finances", owner, "setup-display"], fresh);
              setBase(fresh);
              setPatch({});
              setFailed(false);
            })
          }
        />
      )}
    </Page>
  );
}
