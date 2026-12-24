import type { FinanceRecurringSchedule } from "@personal-os/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { EnumChoice } from "../../components/forms/enum-choice";
import { PaddedSurfaceRows, SectionItem } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { planningTimezoneChoices } from "../settings/planning-timezones";
import { DateField } from "../tasks/date-field";
import { SearchableChoice } from "../tasks/searchable-choice";
import { TextRow } from "./account-editor";
import {
  until,
  useFinanceWrite,
  useRecurringItem,
  useRecurringSchedules,
  useSettled,
} from "./cashflow-data";
import { CashflowForm } from "./cashflow-form";
import {
  cashflowDate,
  costStatement,
  isObligation,
  latestSchedule,
  parseCents,
  type RecurringItem,
  type RecurringKind,
  type ScheduleDraft,
  scheduleCadences,
  scheduleStatement,
  timezoneLabel,
} from "./cashflow-rules";
import { useFinance } from "./data";
import { formatMoney } from "./presentation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

const bases = [
  { value: "fixed", label: "The same every time" },
  { value: "variable", label: "It changes" },
];

function ScheduleForm(props: {
  item: RecurringItem & { revision: number };
  kind: RecurringKind;
  previous: FinanceRecurringSchedule | null;
  account: { name: string; currencyCode: string | null } | undefined;
  timezone: string | undefined;
  /** The cost just changed, so the new schedule starts with the next bill. */
  newCost: boolean;
  /** The item was paused or cancelled after this form opened. */
  closed: boolean;
}) {
  const { api } = useFinance();
  const write = useFinanceWrite();
  // The statement is made about the versions that were open; a refresh never moves them.
  const [{ item, kind, previous, account, timezone }] = useState(props);
  // A cost stated after the schedule replaces the schedule's own amount.
  const cost = previous && isObligation(item) ? costStatement(item) : null;
  const known = cost
    ? { basis: cost.fixedness, cents: cost.expectedAmountCents }
    : { basis: previous?.amountBasis, cents: previous?.amountCents };
  const [draft, setDraft] = useState<ScheduleDraft>({
    cadence: previous?.cadence ?? "",
    timezone: previous?.timezone ?? timezone ?? "",
    anchorLocalDate: previous?.anchorLocalDate ?? null,
    effectiveFrom: props.newCost ? item.nextExpectedDate : null,
    day1: previous?.semimonthlyDays ? String(previous.semimonthlyDays[0]) : "",
    day2: previous?.semimonthlyDays ? String(previous.semimonthlyDays[1]) : "",
    amountBasis: known.basis ?? "",
    amount: known.cents == null ? "" : (known.cents / 100).toFixed(2),
    currencyCode: account?.currencyCode ?? previous?.currencyCode ?? "",
  });
  const [edited, setEdited] = useState(false);
  const [typingAmount, setTypingAmount] = useState(false);
  const [timezones] = useState(() =>
    planningTimezoneChoices(draft.timezone)
      .filter(Boolean)
      .map((value) => ({ value, label: timezoneLabel(value) })),
  );
  const set = <K extends keyof ScheduleDraft>(key: K) => {
    return (value: ScheduleDraft[K]) => {
      if (write.locked.current) return;
      setDraft((current) => ({ ...current, [key]: value }));
      setEdited(true);
    };
  };
  const { statement, errors } = scheduleStatement(draft, {
    source: { kind, id: item.id },
    expectedSourceRevision: item.revision,
    supersedes: previous,
    accountId: item.accountId,
    accountCurrency: account?.currencyCode ?? null,
  });
  const cents = parseCents(draft.amount);
  // Money reads as money until the person edits it; the field then holds exactly what they type.
  const amount =
    typingAmount || cents === undefined || errors.currencyCode
      ? draft.amount
      : formatMoney(cents / 100, draft.currencyCode);
  async function save() {
    if (!statement) return;
    const saved = await write.run(
      statement,
      (idempotencyKey) => api.confirmFinanceRecurringSchedule({ ...statement, idempotencyKey }),
      {
        loading: "Recording your schedule…",
        done: "Recurring schedule confirmed",
        conflict:
          "This schedule could not be recorded: the item or its schedule changed elsewhere, or a matched date falls on or after the effective date. Close and reopen it to review; your entries are still here.",
        rejected: "Couldn’t record this schedule. Check the entries; they are still here.",
        unknown:
          "Couldn’t confirm the schedule was recorded. Your entries are still here. Check the item before retrying.",
      },
    );
    if (saved) router.back();
  }
  return (
    <CashflowForm
      title={item.displayName}
      saveLabel={previous ? "Save schedule" : "Confirm schedule"}
      edited={edited}
      pending={write.pending}
      invalid={!statement || props.closed}
      discard="Your schedule statement has not been recorded."
      onSave={() => void save()}
    >
      <Copy secondary>How much, how often, and when does it start?</Copy>
      {props.closed && (
        <Copy>
          This item is now paused, cancelled or unavailable, so a schedule cannot be recorded for
          it. Your entries are still here; close this form and resume the item first.
        </Copy>
      )}
      <Card rows>
        <PaddedSurfaceRows>
          <EnumChoice
            label="Does it change?"
            icon="wallet"
            value={draft.amountBasis || null}
            valueLabel={draft.amountBasis ? undefined : "Choose"}
            disabled={write.pending}
            options={bases}
            onChange={set("amountBasis")}
          />
          <TextRow
            label="How much"
            value={amount}
            onFocus={() => setTypingAmount(true)}
            onBlur={() => setTypingAmount(false)}
            onChangeText={set("amount")}
            editable={!write.pending}
            correction={
              draft.amount.trim() || draft.amountBasis === "fixed" ? errors.amount : undefined
            }
            keyboardType="decimal-pad"
            placeholder={draft.amountBasis === "fixed" ? "Required" : "Optional"}
          />
          <EnumChoice
            label="How often"
            icon="refresh"
            value={draft.cadence || null}
            valueLabel={draft.cadence ? undefined : "Choose"}
            disabled={write.pending}
            options={scheduleCadences}
            onChange={set("cadence")}
          />
          <SettingsAccentProvider workspace="finances">
            <DateField
              label="First date"
              dateOnly
              value={draft.anchorLocalDate}
              onChange={(value) => {
                const first = value ? value.slice(0, 10) : null;
                // A new schedule applies from its first date unless the person says otherwise.
                if (!previous && draft.effectiveFrom === draft.anchorLocalDate)
                  set("effectiveFrom")(first);
                set("anchorLocalDate")(first);
              }}
            />
          </SettingsAccentProvider>
          {draft.cadence === "semimonthly" && (
            <>
              <TextRow
                label="First day of month"
                value={draft.day1}
                onChangeText={set("day1")}
                editable={!write.pending}
                keyboardType="number-pad"
                maxLength={2}
                placeholder="Required"
              />
              <TextRow
                label="Second day of month"
                value={draft.day2}
                onChangeText={set("day2")}
                editable={!write.pending}
                correction={draft.day1 && draft.day2 ? errors.days : undefined}
                keyboardType="number-pad"
                maxLength={2}
                placeholder="Required"
              />
            </>
          )}
        </PaddedSurfaceRows>
      </Card>
      <MoreOptions
        open={
          !draft.timezone.trim() ||
          !!errors.timezone ||
          !!errors.currencyCode ||
          !!(draft.anchorLocalDate && errors.effectiveFrom) ||
          !!previous
        }
      >
        <Card rows>
          <PaddedSurfaceRows>
            <SectionItem>
              <FinanceRow
                centered
                title="Account"
                value={account?.name ?? (item.accountId ? "Unavailable" : "None yet")}
                icon="finances"
              />
            </SectionItem>
            <SettingsAccentProvider workspace="finances">
              <DateField
                label="Use this schedule from"
                dateOnly
                value={draft.effectiveFrom}
                onChange={(value) => set("effectiveFrom")(value ? value.slice(0, 10) : null)}
              />
            </SettingsAccentProvider>
            <SettingsAccentProvider workspace="finances">
              <SearchableChoice
                label="Timezone"
                icon="clock"
                value={draft.timezone}
                disabled={write.pending}
                options={timezones}
                onChange={set("timezone")}
              />
            </SettingsAccentProvider>
            <TextRow
              label="Currency"
              value={draft.currencyCode}
              onChangeText={(value) => set("currencyCode")(value.toUpperCase())}
              editable={!write.pending}
              correction={draft.currencyCode ? errors.currencyCode : undefined}
              maxLength={3}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="Required"
            />
          </PaddedSurfaceRows>
        </Card>
      </MoreOptions>
      {errors.timezone && <Copy>{errors.timezone}</Copy>}
      {draft.anchorLocalDate && errors.anchorLocalDate && <Copy>{errors.anchorLocalDate}</Copy>}
      {draft.effectiveFrom && errors.effectiveFrom && <Copy>{errors.effectiveFrom}</Copy>}
      <Copy secondary>
        This tells nohmi what to expect. It doesn’t schedule a payment with your bank. If you
        confirmed what it costs, nohmi will ask you to confirm that again.
        {previous
          ? ` This replaces the schedule in effect since ${cashflowDate(previous.effectiveFrom)}; earlier history is kept, and matched dates on or after the new effective date must be reversed first.`
          : ""}
      </Copy>
    </CashflowForm>
  );
}

/** Confirms or revises the schedule of the recurring item named by `kind` and `id`. */
export function FinanceRecurringScheduleEditor() {
  const { kind, id, newCost } = useLocalSearchParams<{
    kind?: string;
    id?: string;
    newCost?: string;
  }>();
  const { query, accounts, item, account, kind: itemKind, timezone } = useRecurringItem(kind, id);
  const schedules = useRecurringSchedules();
  const settled = useSettled(query, schedules, accounts);
  const open = item && (item.status === "active" || item.status === "needs_review");
  // Once the form has opened it stays: a re-read that finds the item paused must not discard
  // the entries. The form then says why it cannot be saved.
  const opened = useRef<Omit<Parameters<typeof ScheduleForm>[0], "closed" | "newCost"> | null>(
    null,
  );
  if (!opened.current && settled && item && open && item.revision && schedules.data)
    opened.current = {
      item: { ...item, revision: item.revision },
      kind: itemKind,
      previous: latestSchedule(schedules.data, { kind: itemKind, id: item.id }),
      account,
      timezone,
    };
  return (
    <ReadState query={until(query, settled)}>
      <Stack.Screen options={{ title: "Schedule" }} />
      <ReadState query={accounts}>
        <ReadState query={schedules}>
          {opened.current ? (
            <ScheduleForm {...opened.current} newCost={!!newCost} closed={!open} />
          ) : (
            <FinanceScreen editor title="Schedule">
              <Copy secondary>
                {item && !open
                  ? "A paused or cancelled item cannot take a schedule. Resume it first."
                  : "This recurring item is unavailable."}
              </Copy>
            </FinanceScreen>
          )}
        </ReadState>
      </ReadState>
    </ReadState>
  );
}
