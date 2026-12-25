import { ApiClientError } from "@personal-os/api-client";
import {
  type FinanceAccount,
  type FinancePayrollChange,
  type FinancePayrollTransition,
  type FinanceProfile,
  type FinanceSetupDraft,
  type FinanceSetupPay,
  type ManualFinanceSetupPay,
  nextPayCalendarDate,
  reviewedMonthlyIncome,
  splitPayComponents,
  unresolvedCurrentPay,
  updateFinanceProfileInputSchema,
} from "@personal-os/domain";
import { useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast, type ToastId } from "../../components/action-toast";
import { byDisplayName } from "../../lib/display-order";
import { spacing } from "../../theme";
import { Field } from "../tasks/ui";
import { amountCents, useCurrentSession } from "./budget-write";
import { useFinance } from "./data";
import { wholeMoney } from "./money-pictures";
import { formatLocalDate } from "./presentation";
import {
  Choice,
  Hint,
  Lead,
  Page,
  type PageProps,
  Question,
  Stack,
  TextButton,
} from "./setup-pieces";

export type PayDecision = {
  semimonthlyDays?: [number, number];
  keep: boolean;
  /** Keep incomplete edits as entered. Parse only the value currently visible. */
  amountText?: string;
  nextDate?: string;
};

/** Two calendar paydays correct pay that nohmi read as every two weeks. */
export function setupPayCadence(row: Pick<FinanceSetupPay, "cadence">, choice?: PayDecision) {
  return row.cadence === "biweekly" && choice?.semimonthlyDays ? "semimonthly" : row.cadence;
}

export function setupAmount(text: string) {
  const value = amountCents(text);
  return value !== null && value > 0 && value <= 2_147_483_647 ? value : null;
}

export function validSetupDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

export function invalidCorrection(choice?: PayDecision) {
  return (
    (choice?.amountText !== undefined && setupAmount(choice.amountText) === null) ||
    (choice?.nextDate !== undefined && !validSetupDate(choice.nextDate))
  );
}

function fundingOptions(draft: FinanceSetupDraft, accounts: readonly FinanceAccount[]) {
  const details = new Map(accounts.map((row) => [row.id, row]));
  const labels = (draft.fundingAccounts ?? []).map((row) => {
    const account = details.get(row.id);
    const detail = [account?.institution, account?.accountMask && `••${account.accountMask}`]
      .filter(Boolean)
      .join(" ");
    return { id: row.id, label: [row.name, detail].filter(Boolean).join(" · ") };
  });
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { label } of labels) {
    if (seen.has(label)) duplicates.add(label);
    seen.add(label);
  }
  return byDisplayName(
    labels.map(({ id, label }) => ({
      id,
      label: duplicates.has(label) ? `${label} · ID ending ${id.slice(-6)}` : label,
    })),
    (row) => row.label,
  );
}

const changes: readonly { kind: FinancePayrollChange; label: string }[] = [
  { kind: "payroll_switch", label: "Same job, new payroll provider" },
  { kind: "job_change", label: "New job, old job ended" },
  { kind: "concurrent", label: "Both jobs are current" },
  { kind: "split_deposit", label: "Same paycheck, split deposits" },
];

const annual = (value: number, currency: string) =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
    minimumFractionDigits: 0,
  }).format(Math.round(value / 5000) * 5000);

export function reviewedTakeHome(draft: FinanceSetupDraft) {
  return reviewedMonthlyIncome(draft.pay, draft.asOf) !== null
    ? draft.plan.incomeMonthlyCents
    : null;
}

export function SetupPaySummary({
  gross,
  monthlyCents,
  currency,
}: {
  gross: number | null;
  monthlyCents: number | null;
  currency: string | null;
}) {
  return (
    <Stack>
      <Question
        title="Salary before tax"
        detail="Your yearly pay before anything is taken out. Optional."
      >
        <Lead>
          {gross === null
            ? "Not entered"
            : !currency
              ? "Currency unavailable"
              : `${annual(gross, currency)} a year`}
        </Lead>
        {gross !== null && currency && (
          <Hint>From your payroll profile · rounded to the nearest 5,000</Hint>
        )}
      </Question>
      <Question
        title="Take-home each month"
        detail="What reaches your bank after tax. This is the number your budget uses."
      >
        <Lead>
          {monthlyCents === null || !currency
            ? "Still estimating"
            : `About ${wholeMoney(monthlyCents / 100, currency)} a month`}
        </Lead>
        <Hint>nohmi adds up the deposits you mark as your pay below.</Hint>
      </Question>
    </Stack>
  );
}

function SalaryEditor({
  profile,
  asOf,
  saved,
  editing,
  setEditing,
}: {
  editing: boolean;
  setEditing: (value: boolean) => void;
  profile: FinanceProfile | null;
  asOf: string;
  saved: (value: FinanceProfile) => void;
}) {
  const { api } = useFinance();
  const current = useCurrentSession();
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState<"reload" | "compare" | null>(null);
  const cents = amountCents(text);
  if (!editing)
    return (
      <TextButton
        label={
          profile?.grossAnnualIncome != null ? "Edit salary before tax" : "Enter salary before tax"
        }
        onPress={() => {
          setText(profile?.grossAnnualIncome?.toString() ?? "");
          setEditing(true);
        }}
      />
    );

  async function reload(saveToast?: ToastId) {
    setPending(true);
    const id = saveToast ?? actionToast("Checking saved salary…").loading();
    try {
      const latest = await api.getFinanceProfile();
      if (!current()) return void dismissToast(id);
      if (!latest) throw new Error("No current payroll profile");
      saved(latest);
      setConflict("compare");
      if (saveToast !== undefined)
        actionToast("Salary changed elsewhere. Check the saved value before replacing it.").error({
          id,
        });
      else actionToast("Saved salary loaded").success({ id });
    } catch {
      if (current())
        actionToast("Salary changed elsewhere. Reload it to compare your entry.").error({ id });
      else dismissToast(id);
    } finally {
      if (current()) setPending(false);
    }
  }

  async function save() {
    if (pending || cents === null || cents <= 0 || cents > 2_147_483_647) return;
    setPending(true);
    const id = actionToast("Saving gross salary…").loading();
    try {
      const result = await api.updateFinanceProfile(
        updateFinanceProfileInputSchema.parse({
          ...profile,
          expectedUpdatedAt: profile?.updatedAt ?? null,
          effectiveDate: profile?.effectiveDate ?? asOf,
          grossAnnualIncome: cents / 100,
        }),
      );
      if (!current()) {
        dismissToast(id);
        return;
      }
      if ("status" in result) {
        if (result.status !== "applied" || !result.result) {
          actionToast("Couldn’t confirm the salary was saved.").error({ id });
          return;
        }
        saved(result.result);
      } else saved(result);
      setConflict(null);
      setEditing(false);
      actionToast("Gross salary saved").success({ id });
    } catch (error) {
      if (current() && error instanceof ApiClientError && error.status === 409) {
        setConflict("reload");
        await reload(id);
        return;
      }
      if (current()) actionToast("Couldn’t save gross salary. Reload or try again.").error({ id });
      else dismissToast(id);
    } finally {
      if (current()) setPending(false);
    }
  }

  return (
    <Stack>
      <Field
        label="Annual gross salary before tax"
        keyboardType="decimal-pad"
        value={text}
        onChangeText={setText}
        editable={!pending}
      />
      {conflict === "compare" ? (
        <Hint>
          {profile?.grossAnnualIncome == null
            ? "No salary is currently saved. Compare your entry before saving."
            : `Currently saved: $${profile.grossAnnualIncome.toLocaleString("en-US", { maximumFractionDigits: 2 })} a year. Compare your entry before replacing it.`}
        </Hint>
      ) : (
        <Hint>Save or cancel your salary edit to continue.</Hint>
      )}
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <Choice
          label="Cancel"
          role="button"
          selected={false}
          disabled={pending}
          onPress={() => {
            if (conflict === "compare") setConflict(null);
            setEditing(false);
          }}
        />
        <Choice
          label={
            conflict === "reload"
              ? "Reload salary"
              : conflict === "compare"
                ? "Replace saved salary"
                : "Save salary"
          }
          role="button"
          selected={false}
          disabled={
            pending ||
            (conflict !== "reload" && (cents === null || cents <= 0 || cents > 2_147_483_647))
          }
          onPress={() => void (conflict === "reload" ? reload() : save())}
        />
      </View>
    </Stack>
  );
}

function evidence(row: FinanceSetupPay) {
  return [row.accountLabel, row.lastDate ? `Last deposit ${formatLocalDate(row.lastDate)}` : null]
    .filter(Boolean)
    .join(" · ");
}

export function SetupPayReview({
  page,
  draft,
  accounts,
  payroll,
  onSalarySaved,
  decisions,
  onDecision,
  confirm,
  renderPay,
}: {
  page: Omit<PageProps, "children" | "title" | "next" | "nextLabel">;
  draft: FinanceSetupDraft;
  accounts: readonly FinanceAccount[];
  payroll: FinanceProfile | null;
  onSalarySaved: (value: FinanceProfile) => void;
  decisions: Record<string, PayDecision>;
  onDecision: (id: string, decision: PayDecision) => void;
  confirm: (input: {
    transition?: FinancePayrollTransition;
    unlinkId?: string;
    manual?: ManualFinanceSetupPay;
  }) => void;
  renderPay: (row: FinanceSetupPay, required?: boolean) => React.ReactNode;
}) {
  const [editingSalary, setEditingSalary] = useState(false);
  const [addingPay, setAddingPay] = useState(false);
  const [payLimit, setPayLimit] = useState(50);
  const [accountId, setAccountId] = useState<string>();
  const funding = fundingOptions(draft, accounts);
  // A default belongs to the moment this form opens. Never retarget an entered paycheck
  // to a different account just because the original account disappears on refresh.
  const selectedAccount = funding.find((row) => row.id === accountId);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState<ManualFinanceSetupPay["cadence"]>("biweekly");
  const [nextDate, setNextDate] = useState("");
  const [dayOne, setDayOne] = useState("");
  const [dayTwo, setDayTwo] = useState("");
  const days: [number, number] = [Number(dayOne), Number(dayTwo)];
  const cents = setupAmount(amount);
  const validDate = validSetupDate(nextDate);
  const manual =
    addingPay &&
    name.trim() &&
    cents !== null &&
    validDate &&
    (cadence !== "semimonthly" ||
      (days.every(Number.isInteger) &&
        days[0] > 0 &&
        days[0] <= 27 &&
        days[1] > days[0] &&
        days[1] <= 31 &&
        nextPayCalendarDate(nextDate, cadence, days) !== null)) &&
    nextDate > draft.asOf &&
    (selectedAccount || (!draft.fundingAccounts && !accountId))
      ? {
          ...(selectedAccount ? { accountId: selectedAccount.id } : {}),
          ...(cadence === "semimonthly" ? { semimonthlyDays: days } : {}),
          name: name.trim(),
          amountCents: cents,
          cadence,
          nextDate,
        }
      : undefined;
  const [showPast, setShowPast] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const [editingChange, setEditingChange] = useState(false);
  const [previousId, setPreviousId] = useState<string | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [kind, setKind] = useState<FinancePayrollChange | null>(null);
  const rows = [...draft.pay, ...(draft.pastPay ?? [])];
  const [effectiveDate, setEffectiveDate] = useState(draft.asOf);
  const [unlinkId, setUnlinkId] = useState<string>();
  const dateValid = validSetupDate(effectiveDate) && effectiveDate <= draft.asOf;
  const transition =
    kind &&
    previousId &&
    currentId &&
    dateValid &&
    rows.some((row) => row.id === previousId) &&
    rows.some((row) => row.id === currentId)
      ? { previousId, currentId, kind, effectiveDate }
      : undefined;
  const ending =
    transition && (transition.kind === "payroll_switch" || transition.kind === "job_change")
      ? splitPayComponents(rows, transition.previousId)
      : new Set<string>();
  const linkedPay = (row: FinanceSetupPay) =>
    row.id === transition?.currentId || (row.id === transition?.previousId && !ending.has(row.id));
  const kept = rows.filter(
    (row) =>
      !ending.has(row.id) &&
      (linkedPay(row) || (decisions[row.id]?.keep ?? (row.reviewed && row.status === "active"))),
  );
  const hasSelected = Boolean(manual) || kept.length > 0;
  const invalidPay = kept.some(
    (row) =>
      invalidCorrection(decisions[row.id]) ||
      (row.cadence !== "irregular" &&
        (decisions[row.id]?.nextDate ?? row.nextDate ?? "") <= draft.asOf),
  );
  const openRows = draft.pay.filter(
    (row) =>
      !ending.has(row.id) && row.id !== transition?.previousId && row.id !== transition?.currentId,
  );
  const unresolved = unresolvedCurrentPay(draft.pay, draft.asOf);
  const main = openRows.filter(
    (row) => row.reviewed || decisions[row.id]?.keep || unresolved.includes(row),
  );
  const invalidCalendar = kept.some((row) => {
    const choice = decisions[row.id];
    const date = choice?.nextDate ?? row.nextDate;
    const cadence = setupPayCadence(row, choice);
    if (cadence !== "semimonthly") return false;
    const anchors = choice?.semimonthlyDays ?? row.payCalendarDays;
    return (
      !date ||
      !validSetupDate(date) ||
      !anchors ||
      anchors.length !== 2 ||
      !anchors[0] ||
      !anchors[1] ||
      anchors[0] > 27 ||
      anchors[0] >= anchors[1] ||
      anchors[1] > 31 ||
      !nextPayCalendarDate(date, cadence, anchors)
    );
  });
  const other = openRows.filter((row) => !main.includes(row));
  return (
    <Page
      {...page}
      title="Your pay"
      nextLabel={
        main.length > payLimit
          ? "Review more pay sources"
          : editingChange
            ? "Confirm pay change"
            : hasSelected
              ? "Confirm selected pay"
              : "Continue"
      }
      disabled={
        page.disabled ||
        editingSalary ||
        (main.length <= payLimit &&
          (invalidPay ||
            invalidCalendar ||
            (editingChange && !transition) ||
            (addingPay && !manual)))
      }
      next={() =>
        main.length > payLimit
          ? setPayLimit((n) => n + 50)
          : confirm({ transition, manual, ...(unlinkId ? { unlinkId } : {}) })
      }
    >
      <Lead>Which deposits are your pay?</Lead>
      <Hint>
        Pay is money you earn and can count on coming again, like a paycheck. Refunds, transfers,
        bank interest and money from friends aren’t pay. nohmi uses your next payday to work out
        what’s left to spend until then.
      </Hint>
      <SetupPaySummary
        gross={payroll?.grossAnnualIncome ?? null}
        monthlyCents={reviewedTakeHome(draft)}
        currency={draft.currencyCode}
      />
      <SalaryEditor
        editing={editingSalary}
        setEditing={setEditingSalary}
        profile={payroll}
        asOf={draft.asOf}
        saved={onSalarySaved}
      />
      {!editingChange &&
        rows
          .filter((row) => row.transition)
          .map((row) => (
            <TextButton
              key={row.id}
              label={
                unlinkId === row.id
                  ? "Keep pay link"
                  : `Unlink ${row.name} from ${rows.find((other) => other.id === row.transition?.previousId)?.name ?? "earlier pay"}`
              }
              onPress={() => setUnlinkId(unlinkId === row.id ? undefined : row.id)}
            />
          ))}
      {unlinkId && (
        <Hint>Confirm to remove the link. Choose which deposits still count below.</Hint>
      )}
      {rows.length > 1 && !editingChange && !unlinkId && (
        <TextButton
          label="Did your pay change?"
          onPress={() => {
            const earlier = rows.filter(
              (row) => row.lastDate && (!row.nextDate || row.nextDate <= draft.asOf),
            );
            const newer = rows.filter(
              (row) => row.lastDate && row.nextDate && row.nextDate > draft.asOf,
            );
            if (
              earlier.length === 1 &&
              newer.length === 1 &&
              earlier[0].lastDate &&
              newer[0].lastDate &&
              earlier[0].lastDate < newer[0].lastDate
            ) {
              setPreviousId(earlier[0].id);
              setCurrentId(newer[0].id);
            }
            setEditingChange(true);
          }}
        />
      )}
      {editingChange && (
        <Stack>
          <Lead>What changed with your pay?</Lead>
          <Hint>
            If a new job or payroll company changed how your deposits look, pick the old one and the
            new one. nohmi then won’t count both.
          </Hint>
          <Question title="Earlier deposit">
            {rows
              .filter((row) => row.id !== currentId)
              .map((row) => (
                <Choice
                  key={row.id}
                  label={[row.name, evidence(row)].filter(Boolean).join(" · ")}
                  selected={previousId === row.id}
                  onPress={() => setPreviousId(row.id)}
                />
              ))}
          </Question>
          <Question title="Newer deposit">
            {rows
              .filter((row) => row.id !== previousId)
              .map((row) => (
                <Choice
                  key={row.id}
                  label={[row.name, evidence(row)].filter(Boolean).join(" · ")}
                  selected={currentId === row.id}
                  onPress={() => setCurrentId(row.id)}
                />
              ))}
          </Question>
          {changes.map((change) => (
            <Choice
              key={change.kind}
              label={change.label}
              selected={kind === change.kind}
              onPress={() => setKind(change.kind)}
            />
          ))}
          <Field
            label="Effective date (YYYY-MM-DD)"
            value={effectiveDate}
            onChangeText={setEffectiveDate}
            placeholder="YYYY-MM-DD"
          />
          {!dateValid && <Hint>Use the date this change took effect, today or earlier.</Hint>}
          {ending.size > 1 && (
            <Hint>
              Moving these deposits to past pay together:{" "}
              {rows
                .filter((row) => ending.has(row.id))
                .map((row) => row.name)
                .join(", ")}
            </Hint>
          )}
          {kind === "split_deposit" && (
            <Hint>
              Use separate accounts with the same pay frequency and upcoming payday. Correct each
              deposit before linking it.
            </Hint>
          )}
          <TextButton
            label="Cancel change"
            onPress={() => {
              setEditingChange(false);
              setPreviousId(null);
              setCurrentId(null);
              setKind(null);
            }}
          />
        </Stack>
      )}
      <Question title="Deposits that keep coming in">
        <Hint>
          Mark each one as your pay or not. Only what you mark as pay counts. You can leave one for
          later.
        </Hint>
        {invalidCalendar && (
          <Hint>Use Fix amount or day to enter both monthly paydays and a matching next date.</Hint>
        )}
        {kept.filter(linkedPay).map((row) => renderPay(row, true))}
        {main.slice(0, payLimit).map((row) => renderPay(row))}
        {!!other.length && (
          <TextButton
            label={showOther ? "Hide other deposits" : `Other deposits (${other.length})`}
            onPress={() => setShowOther(!showOther)}
          />
        )}
        {showOther && other.slice(0, payLimit).map((row) => renderPay(row))}
        {showOther && other.length > payLimit && (
          <TextButton label="Show more deposits" onPress={() => setPayLimit((n) => n + 50)} />
        )}
        {!draft.pay.length && (
          <Hint>
            nohmi found no deposits that repeat. Add your pay below if you get a paycheck.
          </Hint>
        )}
      </Question>
      {addingPay ? (
        <Stack>
          <Question
            title="Add your pay"
            detail="Enter what reaches your bank each payday. If that deposit is also listed above, mark it as not pay so it isn’t counted twice."
          >
            <Field
              label="Job or pay source"
              placeholder="Employer or source"
              value={name}
              onChangeText={setName}
              maxLength={160}
            />
            <Field
              label="Take-home per paycheck"
              placeholder="0.00"
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
            />
            {draft.fundingAccounts && (
              <Question title="Which account gets this pay?">
                {accountId && !selectedAccount && funding.length > 0 && (
                  <Hint>That account is no longer available. Choose another one.</Hint>
                )}
                {funding.length ? (
                  funding.map((row) => (
                    <Choice
                      key={row.id}
                      label={row.label}
                      selected={selectedAccount?.id === row.id}
                      onPress={() => setAccountId(row.id)}
                    />
                  ))
                ) : (
                  <Hint>Connect a current checking account to include this pay.</Hint>
                )}
              </Question>
            )}
            <Question title="How often?">
              {(
                [
                  ["weekly", "Every week"],
                  ["biweekly", "Every 2 weeks"],
                  ["semimonthly", "Twice a month"],
                  ["monthly", "Every month"],
                ] as const
              ).map(([value, label]) => (
                <Choice
                  key={value}
                  label={label}
                  selected={cadence === value}
                  onPress={() => setCadence(value)}
                />
              ))}
            </Question>
            {cadence === "semimonthly" && (
              <Stack>
                <Field
                  label="First payday of the month"
                  value={dayOne}
                  onChangeText={setDayOne}
                  placeholder="1"
                />
                <Field
                  label="Second payday of the month"
                  value={dayTwo}
                  onChangeText={setDayTwo}
                  placeholder="15"
                />
                <Hint>
                  Use 31 for the last day of the month. The next payday must match one of these
                  days.
                </Hint>
              </Stack>
            )}
            <Field
              label="Next payday (YYYY-MM-DD)"
              value={nextDate}
              onChangeText={setNextDate}
              placeholder="YYYY-MM-DD"
            />
            {nextDate && (!validDate || nextDate <= draft.asOf) && (
              <Hint>Use an upcoming date in YYYY-MM-DD format.</Hint>
            )}
            <TextButton label="Cancel new pay" onPress={() => setAddingPay(false)} />
          </Question>
        </Stack>
      ) : (
        <TextButton
          label="Add pay nohmi missed"
          onPress={() => {
            if (!accountId && funding.length === 1) setAccountId(funding[0].id);
            setAddingPay(true);
          }}
        />
      )}
      {!!draft.pastPay?.length && (
        <TextButton
          label={showPast ? "Hide excluded deposits" : "View excluded deposits"}
          onPress={() => setShowPast(!showPast)}
        />
      )}
      {(draft.pastPay ?? [])
        .filter(
          (row) => (showPast || decisions[row.id]?.keep) && !ending.has(row.id) && !linkedPay(row),
        )
        .map((row) => (
          <Stack key={row.id}>
            {renderPay(row)}
            {row.reviewed && decisions[row.id]?.keep && (
              <TextButton
                label="Keep excluded"
                onPress={() => onDecision(row.id, { keep: false })}
              />
            )}
          </Stack>
        ))}
    </Page>
  );
}
