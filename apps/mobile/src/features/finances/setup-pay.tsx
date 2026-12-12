import {
  type FinancePayrollChange,
  type FinancePayrollTransition,
  type FinanceProfile,
  type FinanceSetupDraft,
  type FinanceSetupPay,
  type ManualFinanceSetupPay,
  nextPayCalendarDate,
  splitPayComponents,
  updateFinanceProfileInputSchema,
} from "@personal-os/domain";
import { useState } from "react";
import { View } from "react-native";
import { toast } from "sonner-native";
import { spacing } from "../../theme";
import { Field } from "../tasks/ui";
import { amountCents, useCurrentSession } from "./budget-write";
import { useFinance } from "./data";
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
  amountCents?: number;
  nextDate?: string;
};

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
  const current = draft.pay.filter((row) => row.reviewed && row.status === "active");
  return current.length && current.every((row) => row.steady)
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
      <Question title="Gross salary · before tax">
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
      <Question title="Estimated take-home · after tax">
        <Lead>
          {monthlyCents === null || !currency
            ? "Still estimating"
            : `About ${annual((monthlyCents * 12) / 100, currency)} a year`}
        </Lead>
        <Hint>
          Based on the recurring pay you confirm, including linked deposits and amounts you enter.
        </Hint>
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
  const cents = amountCents(text);
  if (!editing)
    return (
      <TextButton
        label={profile?.grossAnnualIncome != null ? "Edit gross salary" : "Enter gross salary"}
        onPress={() => {
          setText(profile?.grossAnnualIncome?.toString() ?? "");
          setEditing(true);
        }}
      />
    );

  async function save() {
    if (pending || cents === null || cents <= 0 || cents > 2_147_483_647) return;
    setPending(true);
    const id = toast.loading("Saving gross salary…");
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
        toast.dismiss(id);
        return;
      }
      if ("status" in result) {
        if (result.status !== "applied" || !result.result) {
          toast.error("Couldn’t confirm the salary was saved.", { id });
          return;
        }
        saved(result.result);
      } else saved(result);
      setEditing(false);
      toast.success("Gross salary saved", { id });
    } catch {
      if (current()) toast.error("Couldn’t save gross salary. Reload or try again.", { id });
      else toast.dismiss(id);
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
      <Hint>Save or cancel your salary edit to continue.</Hint>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <Choice
          label="Cancel"
          role="button"
          selected={false}
          disabled={pending}
          onPress={() => setEditing(false)}
        />
        <Choice
          label="Save salary"
          role="button"
          selected={false}
          disabled={pending || cents === null || cents <= 0 || cents > 2_147_483_647}
          onPress={() => void save()}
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
  payroll,
  onSalarySaved,
  decisions,
  onDecision,
  confirm,
  renderPay,
}: {
  page: Omit<PageProps, "children" | "title" | "next" | "nextLabel">;
  draft: FinanceSetupDraft;
  payroll: FinanceProfile | null;
  onSalarySaved: (value: FinanceProfile) => void;
  decisions: Record<string, PayDecision>;
  onDecision: (id: string, decision: PayDecision) => void;
  confirm: (input: {
    transition?: FinancePayrollTransition;
    unlinkId?: string;
    manual?: ManualFinanceSetupPay;
  }) => void;
  renderPay: (row: FinanceSetupPay) => React.ReactNode;
}) {
  const [editingSalary, setEditingSalary] = useState(false);
  const [addingPay, setAddingPay] = useState(false);
  const [payLimit, setPayLimit] = useState(50);
  const [accountId, setAccountId] = useState<string>();
  const funding = draft.fundingAccounts ?? [];
  const selectedAccount =
    funding.find((row) => row.id === accountId) ?? (funding.length === 1 ? funding[0] : undefined);
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState<ManualFinanceSetupPay["cadence"]>("biweekly");
  const [nextDate, setNextDate] = useState("");
  const [dayOne, setDayOne] = useState("");
  const [dayTwo, setDayTwo] = useState("");
  const days: [number, number] = [Number(dayOne), Number(dayTwo)];
  const cents = amountCents(amount);
  const validDate =
    /^\d{4}-\d{2}-\d{2}$/.test(nextDate) &&
    Number.isFinite(Date.parse(nextDate)) &&
    new Date(nextDate).toISOString().slice(0, 10) === nextDate;
  const manual =
    addingPay &&
    name.trim() &&
    cents &&
    cents > 0 &&
    cents <= 2_147_483_647 &&
    validDate &&
    (cadence !== "semimonthly" ||
      (days.every(Number.isInteger) &&
        days[0] > 0 &&
        days[0] <= 27 &&
        days[1] > days[0] &&
        days[1] <= 31 &&
        nextPayCalendarDate(nextDate, cadence, days) !== null)) &&
    nextDate > draft.asOf &&
    (!draft.fundingAccounts || selectedAccount)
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
  const dateValid =
    /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) &&
    effectiveDate <= draft.asOf &&
    Number.isFinite(Date.parse(effectiveDate)) &&
    new Date(effectiveDate).toISOString().slice(0, 10) === effectiveDate;
  const transition =
    kind && previousId && currentId && dateValid
      ? { previousId, currentId, kind, effectiveDate }
      : undefined;
  const ending =
    transition && (transition.kind === "payroll_switch" || transition.kind === "job_change")
      ? splitPayComponents(rows, transition.previousId)
      : new Set<string>();
  const hasSelected =
    Boolean(manual) ||
    draft.pay.some((row) => decisions[row.id]?.keep ?? row.reviewed) ||
    (draft.pastPay ?? []).some((row) => decisions[row.id]?.keep);
  const openRows = draft.pay.filter(
    (row) =>
      !ending.has(row.id) && row.id !== transition?.previousId && row.id !== transition?.currentId,
  );
  const main = openRows.filter(
    (row) =>
      row.reviewed ||
      decisions[row.id]?.keep ||
      (row.steady && row.nextDate !== null && row.nextDate > draft.asOf),
  );
  const invalidCalendar = rows.some((row) => {
    const choice = decisions[row.id];
    const date = choice?.nextDate ?? row.nextDate;
    if (row.cadence !== "semimonthly" || ending.has(row.id) || !(choice?.keep ?? row.reviewed))
      return false;
    const anchors = choice?.semimonthlyDays ?? row.payCalendarDays;
    return (
      !date ||
      !anchors ||
      anchors.length !== 2 ||
      !anchors[0] ||
      !anchors[1] ||
      anchors[0] > 27 ||
      anchors[0] >= anchors[1] ||
      anchors[1] > 31 ||
      !nextPayCalendarDate(date, row.cadence, anchors)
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
        invalidCalendar ||
        (editingChange && !transition) ||
        (addingPay && !manual)
      }
      next={() =>
        main.length > payLimit
          ? setPayLimit((n) => n + 50)
          : confirm({ transition, manual, ...(unlinkId ? { unlinkId } : {}) })
      }
    >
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
      <Question title="Which deposits are regular pay now?">
        <Hint>
          Only confirmed pay counts toward the estimate. You can review undecided deposits later.
        </Hint>
        {invalidCalendar && (
          <Hint>Use Fix amount or day to enter both monthly paydays and a matching next date.</Hint>
        )}
        {main.slice(0, payLimit).map(renderPay)}
        {!!other.length && (
          <TextButton
            label={showOther ? "Hide other deposits" : `Other deposits (${other.length})`}
            onPress={() => setShowOther(!showOther)}
          />
        )}
        {showOther && other.slice(0, payLimit).map(renderPay)}
        {showOther && other.length > payLimit && (
          <TextButton label="Show more deposits" onPress={() => setPayLimit((n) => n + 50)} />
        )}
        {!draft.pay.length && <Hint>No recurring deposits are ready to review.</Hint>}
      </Question>
      {addingPay ? (
        <Stack>
          <Question
            title="Current pay to add"
            detail="Use your regular take-home amount per paycheck. Leave any duplicate bank entries unselected."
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
                {funding.length ? (
                  funding.map((row) => (
                    <Choice
                      key={row.id}
                      label={row.name}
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
        <TextButton label="Add current pay manually" onPress={() => setAddingPay(true)} />
      )}
      {!!draft.pastPay?.length && (
        <TextButton
          label={showPast ? "Hide excluded deposits" : "View excluded deposits"}
          onPress={() => setShowPast(!showPast)}
        />
      )}
      {showPast &&
        (draft.pastPay ?? [])
          .filter((row) => row.id !== transition?.previousId && row.id !== transition?.currentId)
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
