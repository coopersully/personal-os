import {
  createFinanceBudgetVersionInputSchema,
  type FinanceBudgetAllocation,
  type FinanceBudgetBucket,
  type FinanceBudgetResource,
  type FinanceBudgetVersion,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack } from "expo-router";
import { type PropsWithChildren, type ReactNode, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Actions } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace, useFormKeyboardOffset } from "../../components/forms/form-save";
import { MoreOptions } from "../../components/forms/more-options";
import { PaddedSurfaceRows } from "../../components/forms/section-content";
import { hasPictures } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { byDisplayName } from "../../lib/display-order";
import { TextRow } from "./account-editor";
import { approveBudget } from "./budget-amounts";
import { BudgetPlanPhone } from "./budget-plan-phone";
import { firstBudget, withCushion, withRowAmount } from "./budget-rows";
import { amountCents, budgetMonth, monthName, writeFailure } from "./budget-write";
import { MoneyCreateWaiting } from "./create-page";
import { useCurrentSession } from "./current-session";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import { bandLabel, bandOf } from "./money-pictures";
import { formatMoney } from "./presentation";
import { spendingMonth } from "./spending-math";
import { Card, Copy, FinanceScreen, ReadState, Section } from "./ui";
import { type UsualSpending, useUsualSpending } from "./usual-spending";

type Named = { id: string; name: string };
type AllocationKind = FinanceBudgetAllocation["kind"];
interface ResourceDraft {
  rowId: number;
  key: string;
  kind: FinanceBudgetResource["kind"];
  amount: string;
  description: string;
  sourceId: string;
}
interface AllocationDraft {
  original?: FinanceBudgetAllocation | undefined;
  rowId: number;
  key: string;
  kind: AllocationKind;
  amount: string;
  description: string;
  categoryId: string;
  legacyCategory: string;
  accountId: string;
  goalId: string;
}

const resourceKinds = [
  { value: "income", label: "Income" },
  { value: "reserve_draw", label: "From savings" },
  { value: "borrowing", label: "Borrowing" },
  { value: "other", label: "Something else" },
] as const;
const allocationKinds = [
  { value: "spending", label: "Spending" },
  { value: "savings", label: "Savings" },
  { value: "debt", label: "Debt payment" },
  { value: "goal", label: "Goal" },
  { value: "buffer", label: "Cushion" },
] as const;

/** Says plainly whether the version being revised is the approved budget or not. */
const versionStatus: Record<FinanceBudgetVersion["status"], string> = {
  active: "the approved budget",
  proposed: "a proposal that is not approved",
  incomplete: "an incomplete draft that is not approved",
  retired: "a retired budget",
};

let rows = 0;
const nextRow = () => {
  rows += 1;
  return rows;
};
const resourceDraft = (value?: FinanceBudgetResource): ResourceDraft => ({
  rowId: nextRow(),
  key: value?.key ?? "",
  kind: value?.kind ?? "income",
  amount: value ? value.amount.toFixed(2) : "",
  description: value?.description ?? "",
  sourceId: value?.sourceId ?? "",
});
const allocationDraft = (value?: FinanceBudgetAllocation): AllocationDraft => ({
  original: value,
  rowId: nextRow(),
  key: value?.key ?? "",
  kind: value?.kind ?? "spending",
  amount: value ? value.amount.toFixed(2) : "",
  description: value?.description ?? "",
  categoryId: value?.kind === "spending" ? (value.categoryId ?? "") : "",
  legacyCategory: value?.kind === "spending" ? (value.legacyCategory ?? "") : "",
  accountId: value?.kind === "debt" ? value.accountId : "",
  goalId: value && "goalId" in value ? (value.goalId ?? "") : "",
});
const cushionDraft = (): AllocationDraft => ({
  ...allocationDraft(),
  key: "Cushion",
  kind: "buffer",
});
const optional = <K extends string>(key: K, value: string) =>
  (value.trim() ? { [key]: value.trim() } : {}) as { [P in K]?: string };

function resourceInput(row: ResourceDraft): FinanceBudgetResource {
  return {
    key: row.key.trim(),
    kind: row.kind,
    amount: Number(row.amount),
    ...optional("description", row.description),
    ...optional("sourceId", row.sourceId),
  };
}
/** Only the links that belong to the row's kind are sent; a kind change never carries one over. */
function allocationInput(row: AllocationDraft): FinanceBudgetAllocation {
  const original = row.original?.kind === row.kind ? row.original : undefined;
  const base = {
    ...(original?.group ? { group: original.group } : {}),
    key: row.key.trim(),
    amount: Number(row.amount),
    ...optional("description", row.description),
  };
  if (row.kind === "spending")
    return {
      ...base,
      kind: "spending",
      ...(original?.kind === "spending" && original.setAside
        ? {
            setAside: true,
            ...(original.obligationId ? { obligationId: original.obligationId } : {}),
          }
        : {}),
      ...optional("categoryId", row.categoryId),
      ...optional("legacyCategory", row.legacyCategory),
    };
  if (row.kind === "debt") return { ...base, kind: "debt", accountId: row.accountId };
  if (row.kind === "goal") return { ...base, kind: "goal", goalId: row.goalId };
  if (row.kind === "savings")
    return { ...base, kind: "savings", ...optional("goalId", row.goalId) };
  return { ...base, kind: "buffer" };
}

/** The months a plan can start in: this one, the next six, and the one it already starts in. */
function monthOptions(current: string, thisMonth: string) {
  const [year = 0, month = 1] = thisMonth.split("-").map(Number);
  const months = thisMonth
    ? Array.from({ length: 7 }, (_, index) =>
        new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 7),
      )
    : [];
  return [...new Set([...(current ? [current] : []), ...months])]
    .sort()
    .map((value) => ({ value, label: monthName(value) }));
}

/** What a plan line asks for by default, with the rest one tap away. */
function LineCard({
  name,
  open = false,
  details,
  onRemove,
  children,
}: PropsWithChildren<{
  name: string;
  open?: boolean;
  details: ReactNode;
  onRemove?: (() => void) | undefined;
}>) {
  const [shown, setShown] = useState(open);
  return (
    <Card rows>
      <PaddedSurfaceRows>
        {children}
        {shown && details}
      </PaddedSurfaceRows>
      <Actions>
        {onRemove && (
          <Action
            label="Remove"
            accessibilityLabel={`Remove ${name}`}
            destructive
            onPress={onRemove}
          />
        )}
        <Action
          label={shown ? "Fewer options" : "More options"}
          accessibilityLabel={`${shown ? "Fewer" : "More"} options for ${name}`}
          onPress={() => setShown((value) => !value)}
        />
      </Actions>
    </Card>
  );
}

/** A saved link stays selectable even when its record can no longer be listed. */
function linkOptions(records: Named[], value: string, none: string) {
  return [
    { value: "", label: none },
    ...(value && !records.some((item) => item.id === value)
      ? [{ value, label: "Saved record" }]
      : []),
    ...records.map((item) => ({ value: item.id, label: item.name })),
  ];
}

/** A line linked to a category takes its name, unless the person named the line themselves. */
function namedAfter(row: AllocationDraft, categoryId: string, categories: Named[]) {
  const find = (id: string) => categories.find((item) => item.id === id)?.name;
  const own = row.key.trim() && row.key !== "Spending" && row.key !== find(row.categoryId);
  const key = find(categoryId);
  return key && !own ? { key } : {};
}

function PlanForm({
  record,
  categories,
  accounts,
  goals,
  buckets,
  usual,
  first,
  band,
  onReload,
}: {
  record: FinanceBudgetVersion | null;
  categories: Named[];
  accounts: Named[];
  goals: Named[];
  buckets: readonly FinanceBudgetBucket[];
  usual: UsualSpending | null;
  /** What a first plan on iPhone starts from. */
  first: ReturnType<typeof firstBudget> | null;
  /** The part of the plan that was tapped on iPhone. */
  band: string | undefined;
  onReload: () => void;
}) {
  const { api, owner, timezone } = useFinance();
  const client = useQueryClient();
  const keyboardOffset = useFormKeyboardOffset();
  const current = useCurrentSession();
  // The reviewed version stays with the draft; a background refresh never replaces either.
  const [snapshot] = useState(record);
  const thisMonth = timezone ? spendingMonth(timezone) : "";
  const [month, setMonth] = useState(() => {
    const from = snapshot?.effectiveFrom ?? thisMonth;
    // iPhone fills this month in from the last plan, never a month that is over.
    return hasPictures && from < thisMonth ? thisMonth : from;
  });
  const [rationale, setRationale] = useState(snapshot?.rationale ?? "");
  const [assumptions, setAssumptions] = useState(() =>
    (snapshot?.assumptions ?? []).map((value) => ({ rowId: nextRow(), value })),
  );
  const [resources, setResources] = useState<ResourceDraft[]>(() =>
    snapshot
      ? snapshot.resources.map(resourceDraft)
      : first?.resources.length
        ? first.resources.map(resourceDraft)
        : [{ ...resourceDraft(), key: "Income" }],
  );
  const [asksIncome] = useState(hasPictures && !snapshot && !first?.resources.length);
  const [allocations, setAllocations] = useState<AllocationDraft[]>(() =>
    snapshot
      ? snapshot.allocations.map(allocationDraft)
      : first?.allocations.length
        ? withCushion(
            first.allocations.map(allocationDraft),
            first.resources.reduce((sum, row) => sum + Math.round(row.amount * 100), 0),
            cushionDraft,
          )
        : [{ ...allocationDraft(), key: "Spending" }],
  );
  // Settled once, so a line never leaves its place while its amount changes.
  const [leadIds] = useState(() =>
    allocations
      .filter(({ original }) => original && bandOf(original) === band)
      .map(({ rowId }) => rowId),
  );
  const [edited, setEdited] = useState(false);
  const [pending, setPending] = useState(false);
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);

  const changeResource = (rowId: number, change: Partial<ResourceDraft>) => {
    setResources((list) => list.map((row) => (row.rowId === rowId ? { ...row, ...change } : row)));
    setEdited(true);
  };
  const changeAllocation = (rowId: number, change: Partial<AllocationDraft>) => {
    setAllocations((list) =>
      list.map((row) => (row.rowId === rowId ? { ...row, ...change } : row)),
    );
    setEdited(true);
  };

  const resourceCents = resources.map((row) => amountCents(row.amount));
  const allocationCents = allocations.map((row) => amountCents(row.amount));
  const amountsValid = [...resourceCents, ...allocationCents].every((value) => value !== null);
  const total = (list: (number | null)[]) => list.reduce<number>((sum, n) => sum + (n ?? 0), 0);
  const delta = total(resourceCents) - total(allocationCents);
  const balanced = amountsValid && delta === 0 && resources.length > 0 && allocations.length > 0;
  const unique = (list: { key: string }[]) =>
    list.every((row) => row.key.trim()) &&
    new Set(list.map((row) => row.key.trim())).size === list.length;
  const problem = !budgetMonth(month)
    ? "Choose the month this budget starts."
    : !unique(resources) || !unique(allocations)
      ? "Give each line its own name."
      : allocations.some(
            (row) =>
              (row.kind === "debt" && !row.accountId) || (row.kind === "goal" && !row.goalId),
          )
        ? "Choose the account for each debt payment and the goal for each goal."
        : assumptions.some((row) => !row.value.trim())
          ? "Fill in or remove the empty notes."
          : null;
  const balance = !amountsValid
    ? "Enter amounts with up to two decimal places"
    : balanced
      ? "Every cent assigned"
      : `${formatMoney(Math.abs(delta) / 100, "USD")} ${delta > 0 ? "left to assign" : "over-assigned"}`;

  // On iPhone the button also approves, so a plan can be used as it stands.
  const changed =
    edited ||
    (hasPictures && (month !== snapshot?.effectiveFrom || snapshot.status === "proposed"));
  const phoneTitle = budgetMonth(month) ? `${monthName(month).split(" ")[0]} budget` : "Budget";

  const close = () =>
    edited
      ? confirmChoice({
          title: "Discard changes?",
          message: "Unsaved edits to this plan will be lost.",
          cancel: "Keep editing",
          accept: "Discard",
          destructive: true,
          onAccept: () => router.back(),
        })
      : router.back();
  const reload = () =>
    confirmChoice({
      title: "Reload latest version?",
      message: "Your draft will be replaced by the latest saved plan.",
      cancel: "Keep draft",
      accept: "Reload",
      destructive: true,
      onAccept: onReload,
    });

  /** Puts a saved proposal in use. The person asked for exactly that with the button. */
  async function use(proposal: FinanceBudgetVersion, id: string | number) {
    if (!(await approveBudget(api, proposal, randomUUID()).catch(() => false))) return false;
    await client.invalidateQueries({ queryKey: ["finances", owner] });
    if (!current()) dismissToast(id);
    else {
      actionToast(`${phoneTitle} is in use`).success({ id });
      router.back();
    }
    return true;
  }

  async function save() {
    if (lock.current || !changed || stale || !balanced || problem) return;
    const parsed = createFinanceBudgetVersionInputSchema.safeParse({
      allocations: allocations
        // A bar dragged to nothing is a line the plan no longer has.
        .filter((row) => !hasPictures || amountCents(row.amount))
        .map(allocationInput),
      assumptions: assumptions.map((row) => row.value.trim()),
      effectiveFrom: month,
      // The note is optional here; the budget’s history always says where it came from.
      rationale: rationale.trim() || `Budget for ${monthName(month)}.`,
      resources: resources.map(resourceInput),
      idempotencyKey: "validate",
    });
    if (!parsed.success) {
      actionToast(
        `Check this plan before saving: ${parsed.error.issues[0]?.message ?? "a field is not valid"}.`,
      ).error();
      return;
    }
    const revision = snapshot
      ? { planId: snapshot.planId, expectedVersion: snapshot.version }
      : null;
    const payload = JSON.stringify({ ...parsed.data, ...revision });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    const input = { ...parsed.data, idempotencyKey: attempt.current.key };
    lock.current = true;
    setPending(true);
    const id = actionToast(hasPictures ? "Saving your budget…" : "Saving proposal…").loading();
    try {
      const result = revision
        ? await api.reviseFinanceBudget({ ...input, ...revision })
        : await api.createFinanceBudget(input);
      if (!current()) return void dismissToast(id);
      if (result.outcome !== "completed" || !result.data) {
        // The server answered without saving a version. Only a failure frees the request.
        if (result.outcome === "failed") attempt.current = null;
        const message = result.communication.headline || "The plan was not saved.";
        if (result.outcome === "failed") actionToast(message).error({ id });
        else actionToast(message).info({ id });
        return;
      }
      attempt.current = null;
      const saved = result.data;
      await client.invalidateQueries({ queryKey: ["finances", owner] });
      if (!current()) return void dismissToast(id);
      if (hasPictures && (await use(saved, id))) return;
      if (!current()) return void dismissToast(id);
      if (saved.status === "proposed") {
        actionToast(
          `Version ${saved.version} saved as a proposal. Approve it to make it active.`,
        ).unseen({
          id,
        });
        router.replace({
          pathname: "/finance-chat-reference",
          params: { kind: "budget_plan", id: saved.planId, versionId: saved.id },
        });
      } else {
        actionToast(`Version ${saved.version} saved.`).success({ id });
        router.back();
      }
    } catch (error) {
      if (!current()) return void dismissToast(id);
      const failure = writeFailure(error);
      if (failure !== "unknown" && failure !== "in_progress") attempt.current = null;
      if (failure === "conflict") {
        setStale(true);
        void client.invalidateQueries({ queryKey: ["finances", owner, "budget"] });
      }
      actionToast(
        failure === "conflict"
          ? "This plan changed elsewhere. Your draft is still here; reload the latest version to revise it."
          : failure === "failed_before"
            ? "That save failed and nothing was saved. Your draft is still here; save again to retry."
            : failure === "in_progress"
              ? "This save is still in progress. Wait a moment, then save again."
              : failure === "rejected"
                ? "Couldn’t save this proposal. Your draft is still here."
                : "Couldn’t confirm the save. Your draft is still here; saving again won’t create a second version.",
      ).error({ id });
    } finally {
      lock.current = false;
      if (current()) setPending(false);
    }
  }

  // The toast reports the conflict; only its recovery control stays on the page.
  const conflict = stale && (
    <Actions inset={false}>
      <Action label="Reload latest version" disabled={pending} onPress={reload} />
    </Actions>
  );
  const lines = (
    <>
      <Card rows>
        <PaddedSurfaceRows>
          <EnumChoice
            label="Starts in"
            icon="calendar"
            value={month}
            valueLabel={month ? undefined : "Choose"}
            disabled={pending}
            options={monthOptions(month, timezone ? spendingMonth(timezone) : "")}
            onChange={(value) => {
              setMonth(value);
              setEdited(true);
            }}
          />
        </PaddedSurfaceRows>
      </Card>
      <Section title="Money coming in">
        {resources.map((row, index) => {
          const name = `income ${index + 1}`;
          return (
            <LineCard
              key={row.rowId}
              name={name}
              onRemove={
                pending || resources.length === 1
                  ? undefined
                  : () => {
                      setResources((list) => list.filter((item) => item.rowId !== row.rowId));
                      setEdited(true);
                    }
              }
              details={
                <>
                  <EnumChoice
                    label="Type"
                    accessibilityLabel={`Type of ${name}`}
                    icon="categoryLayers"
                    value={row.kind}
                    disabled={pending}
                    options={resourceKinds}
                    onChange={(kind) =>
                      changeResource(row.rowId, { kind: kind as ResourceDraft["kind"] })
                    }
                  />
                  <EnumChoice
                    label="Account"
                    accessibilityLabel={`Account of ${name}`}
                    icon="wallet"
                    value={row.sourceId}
                    disabled={pending}
                    options={linkOptions(accounts, row.sourceId, "None")}
                    onChange={(sourceId) => changeResource(row.rowId, { sourceId })}
                  />
                  <TextRow
                    label="Note"
                    accessibilityLabel={`Note on ${name}`}
                    value={row.description}
                    onChangeText={(description) => changeResource(row.rowId, { description })}
                    editable={!pending}
                    maxLength={500}
                    placeholder="Optional"
                  />
                </>
              }
            >
              <TextRow
                label="Name"
                accessibilityLabel={`Name of ${name}`}
                value={row.key}
                onChangeText={(key) => changeResource(row.rowId, { key })}
                editable={!pending}
                maxLength={120}
                placeholder="Paycheck"
              />
              <TextRow
                label="Amount"
                accessibilityLabel={`Amount of ${name}`}
                value={row.amount}
                onChangeText={(amount) => changeResource(row.rowId, { amount })}
                editable={!pending}
                keyboardType="decimal-pad"
                placeholder="0.00"
                correction={
                  row.amount && amountCents(row.amount) === null
                    ? "Enter an amount such as 3000.00."
                    : undefined
                }
              />
            </LineCard>
          );
        })}
        <Actions inset={false}>
          <Action
            label="Add income"
            disabled={pending || resources.length >= 100}
            onPress={() => {
              setResources((list) => [...list, resourceDraft()]);
              setEdited(true);
            }}
          />
        </Actions>
      </Section>
      <Section title="Where it goes">
        {allocations.map((row, index) => {
          const name = `line ${index + 1}`;
          const linked = row.kind === "spending" && !!row.categoryId;
          const nameRow = (
            <TextRow
              label="Name"
              accessibilityLabel={`Name of ${name}`}
              value={row.key}
              onChangeText={(key) => changeAllocation(row.rowId, { key })}
              editable={!pending}
              maxLength={120}
              placeholder="Required"
            />
          );
          return (
            <LineCard
              key={row.rowId}
              name={name}
              onRemove={
                pending || allocations.length === 1
                  ? undefined
                  : () => {
                      setAllocations((list) => list.filter((item) => item.rowId !== row.rowId));
                      setEdited(true);
                    }
              }
              details={
                <>
                  <EnumChoice
                    label="Type"
                    accessibilityLabel={`Type of ${name}`}
                    icon="categoryLayers"
                    value={row.kind}
                    disabled={pending}
                    options={allocationKinds}
                    onChange={(kind) =>
                      changeAllocation(row.rowId, { kind: kind as AllocationKind })
                    }
                  />
                  {linked && nameRow}
                  <TextRow
                    label="Note"
                    accessibilityLabel={`Note on ${name}`}
                    value={row.description}
                    onChangeText={(description) => changeAllocation(row.rowId, { description })}
                    editable={!pending}
                    maxLength={500}
                    placeholder="Optional"
                  />
                </>
              }
            >
              {row.kind === "spending" && (
                <EnumChoice
                  label="Category"
                  accessibilityLabel={`Category of ${name}`}
                  icon="categoryTags"
                  value={row.categoryId}
                  disabled={pending}
                  options={linkOptions(categories, row.categoryId, "None")}
                  onChange={(categoryId) =>
                    changeAllocation(row.rowId, {
                      categoryId,
                      ...namedAfter(row, categoryId, categories),
                    })
                  }
                />
              )}
              {!linked && nameRow}
              <TextRow
                label="Amount"
                accessibilityLabel={`Amount of ${name}`}
                value={row.amount}
                onChangeText={(amount) => changeAllocation(row.rowId, { amount })}
                editable={!pending}
                keyboardType="decimal-pad"
                placeholder="0.00"
                correction={
                  row.amount && amountCents(row.amount) === null
                    ? "Enter an amount such as 600.00."
                    : undefined
                }
              />
              {row.kind === "debt" && (
                <EnumChoice
                  label="Account"
                  accessibilityLabel={`Account of ${name}`}
                  icon="finances"
                  value={row.accountId}
                  disabled={pending}
                  options={linkOptions(accounts, row.accountId, "Choose")}
                  onChange={(accountId) => changeAllocation(row.rowId, { accountId })}
                />
              )}
              {(row.kind === "goal" || row.kind === "savings") && (
                <EnumChoice
                  label="Goal"
                  accessibilityLabel={`Goal of ${name}`}
                  icon="target"
                  value={row.goalId}
                  disabled={pending}
                  options={linkOptions(goals, row.goalId, row.kind === "goal" ? "Choose" : "None")}
                  onChange={(goalId) => changeAllocation(row.rowId, { goalId })}
                />
              )}
            </LineCard>
          );
        })}
        <Actions inset={false}>
          <Action
            label="Add a line"
            disabled={pending || allocations.length >= 500}
            onPress={() => {
              setAllocations((list) => [...list, allocationDraft()]);
              setEdited(true);
            }}
          />
        </Actions>
      </Section>
      <Card>
        <Copy>{balance}</Copy>
        {amountsValid && (
          <Copy secondary>
            {`Coming in ${formatMoney(total(resourceCents) / 100, "USD")} · Planned ${formatMoney(total(allocationCents) / 100, "USD")}`}
          </Copy>
        )}
      </Card>
    </>
  );
  const assumptionRows = assumptions.map((row, index) => (
    <View key={row.rowId}>
      <TextRow
        label={`Note ${index + 1}`}
        value={row.value}
        onChangeText={(value) => {
          setAssumptions((list) =>
            list.map((item) => (item.rowId === row.rowId ? { ...item, value } : item)),
          );
          setEdited(true);
        }}
        editable={!pending}
        multiline
        maxLength={1000}
        placeholder="Required"
      />
      <Actions>
        <Action
          label={`Remove note ${index + 1}`}
          destructive
          disabled={pending}
          onPress={() => {
            setAssumptions((list) => list.filter((item) => item.rowId !== row.rowId));
            setEdited(true);
          }}
        />
      </Actions>
    </View>
  ));
  const addAssumption = (
    <Actions inset={false}>
      <Action
        label="Add note"
        disabled={pending || assumptions.length >= 100}
        onPress={() => {
          setAssumptions((list) => [...list, { rowId: nextRow(), value: "" }]);
          setEdited(true);
        }}
      />
    </Actions>
  );

  if (hasPictures)
    return (
      <SettingsAccentProvider workspace="finances">
        <BudgetPlanPhone
          title={phoneTitle}
          lines={allocations}
          buckets={buckets}
          usual={usual}
          incomeCents={total(resourceCents)}
          plannedCents={total(allocationCents)}
          income={asksIncome ? (resources[0]?.amount ?? "") : null}
          note={rationale}
          problem={problem}
          open={!!problem || (!!snapshot && !balanced)}
          pending={pending}
          ready={changed && !stale && balanced && !problem}
          onAmount={(rowIds, cents) => {
            setAllocations((list) =>
              withCushion(withRowAmount(list, rowIds, cents), total(resourceCents), cushionDraft),
            );
            setEdited(true);
          }}
          onIncome={(amount) => {
            const [first] = resources;
            if (first) changeResource(first.rowId, { amount });
            setAllocations((list) => withCushion(list, amountCents(amount) ?? 0, cushionDraft));
          }}
          onNote={(value) => {
            setRationale(value);
            setEdited(true);
          }}
          onClose={close}
          onUse={() => void save()}
          conflict={conflict}
          lead={
            leadIds.length
              ? {
                  title: bandLabel(band) ?? "",
                  rowIds: leadIds,
                  nameOf: (rowId) => {
                    const line = allocations.find((row) => row.rowId === rowId);
                    return [...goals, ...accounts].find(
                      (item) => item.id === (line?.goalId || line?.accountId),
                    )?.name;
                  },
                }
              : null
          }
        >
          {lines}
          <Section title="Notes">
            {assumptions.length > 0 && (
              <Card rows>
                <PaddedSurfaceRows>{assumptionRows}</PaddedSurfaceRows>
              </Card>
            )}
            {addAssumption}
          </Section>
        </BudgetPlanPhone>
      </SettingsAccentProvider>
    );
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen
        options={{
          title: "",
          gestureEnabled: false,
          headerBackVisible: false,
          ...editorDismissOptions({
            label: edited ? "Cancel" : "Close",
            onPress: close,
            disabled: pending,
          }),
        }}
      />
      <SettingsAccentProvider workspace="finances">
        <FinanceScreen editor title={snapshot ? "Change your budget" : "Make a budget"}>
          <Copy secondary>
            {snapshot
              ? `You’re changing version ${snapshot.version}, ${versionStatus[snapshot.status]}. `
              : ""}
            Nothing changes until you approve it on the next page.
          </Copy>
          {conflict}
          {lines}
          <MoreOptions open={assumptions.length > 0 || !!rationale}>
            <Section title="Notes">
              <Card rows>
                <PaddedSurfaceRows>
                  <TextRow
                    label="Why this plan"
                    value={rationale}
                    onChangeText={(value) => {
                      setRationale(value);
                      setEdited(true);
                    }}
                    editable={!pending}
                    multiline
                    maxLength={4000}
                    placeholder="Optional"
                  />
                  {assumptionRows}
                </PaddedSurfaceRows>
              </Card>
              {addAssumption}
            </Section>
          </MoreOptions>
          {edited && problem && <Copy secondary>{problem}</Copy>}
          <View style={{ height: 80 }} />
        </FinanceScreen>
        <FormSaveSpace />
        <FormSave
          workspace="finances"
          label="Review budget"
          keyboardOffset={keyboardOffset}
          disabled={!edited || pending || stale || !balanced || !!problem}
          onPress={() => void save()}
        />
      </SettingsAccentProvider>
    </View>
  );
}

/** Revises the current plan, or creates the first one, as a proposal that still needs approval. */
export function BudgetPlanEditor({
  band,
  planId,
  versionId,
}: {
  band?: string | undefined;
  /** The plan to change. Left out, it is the one the server says comes first. */
  planId?: string | undefined;
  /** The version the person was looking at. */
  versionId?: string | undefined;
}) {
  const { timezone } = useFinance();
  const month = timezone ? spendingMonth(timezone) : undefined;
  const query = useFinanceRead(planId ? ["budget", planId] : ["budget"], (api) =>
    api.getFinanceBudget(planId),
  );
  // Asked once: a refresh behind an open draft never takes the draft away.
  const [settled, setSettled] = useState(!planId);
  const found = query.data?.data;
  if (!settled && found && (!versionId || found.id === versionId)) setSettled(true);
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories());
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const goals = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  // Only iPhone draws buckets, the usual month and a first plan filled in from both.
  const bucketed = useFinanceRead(
    ["budget-buckets", month],
    (api) => api.listFinanceBudgetBuckets(month),
    hasPictures,
  );
  const spent = useUsualSpending(hasPictures);
  const streams = useFinanceRead(
    ["income-streams"],
    (api) => api.listFinanceIncomeStreams(),
    hasPictures,
  );
  // A first plan is filled in once, so it waits for what it is filled in from.
  const waits =
    hasPictures &&
    query.data?.data === null &&
    (categories.isPending || streams.isPending || spent.isLoading);
  // Each reload starts a new form on the latest version; a refresh alone never does.
  const [generation, setGeneration] = useState(0);
  const current = useCurrentSession();
  async function reload() {
    const id = actionToast("Loading the latest plan…").loading();
    const result = await query.refetch();
    if (!current()) return void dismissToast(id);
    if (result.isError) {
      actionToast("Couldn’t load the latest plan. Your draft is still here.").error({ id });
      return;
    }
    actionToast("Latest plan loaded").success({ id });
    setGeneration((value) => value + 1);
  }
  if (!settled && query.data && !query.isFetching && !query.isError)
    return (
      <MoneyCreateWaiting title="Budget" onClose={() => router.back()}>
        <Copy>
          {found
            ? "This plan changed since you looked at it."
            : "This plan isn’t here anymore, so there is nothing to change."}
        </Copy>
        {found && (
          <Actions inset={false}>
            <Action label="Open the latest version" onPress={() => setSettled(true)} />
          </Actions>
        )}
      </MoneyCreateWaiting>
    );
  if (hasPictures && (!query.data || waits || !settled))
    return (
      <MoneyCreateWaiting title="Budget" onClose={() => router.back()}>
        <ReadState query={query}>
          <Placeholder label="Loading finance data" />
        </ReadState>
      </MoneyCreateWaiting>
    );
  return (
    <ReadState query={query}>
      {query.data && !waits && settled ? (
        <PlanForm
          key={generation}
          record={query.data.data}
          categories={categories.data ?? []}
          accounts={byDisplayName(accounts.data?.accounts, (account) => account.name)}
          goals={(goals.data?.data ?? []).filter((goal) => goal.status !== "removed")}
          buckets={bucketed.data?.taxonomy?.buckets ?? []}
          usual={spent.usual}
          first={
            hasPictures && !query.data.data
              ? firstBudget(spent.usual, streams.data ?? [], categories.data ?? [])
              : null
          }
          band={band}
          onReload={() => void reload()}
        />
      ) : null}
    </ReadState>
  );
}
