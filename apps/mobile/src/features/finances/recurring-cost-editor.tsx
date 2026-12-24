import type { FinanceRecurringObligation } from "@personal-os/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { EnumChoice } from "../../components/forms/enum-choice";
import { PaddedSurfaceRows, SectionItem } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { DateField } from "../tasks/date-field";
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
  cadenceLabel,
  costStatement,
  exactCents,
  isObligation,
  latestSchedule,
  parseCents,
} from "./cashflow-rules";
import { useFinance } from "./data";
import { isCalendarDate } from "./goal-progress";
import { formatMoney } from "./presentation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

const kinds = [
  { value: "fixed", label: "The same every time" },
  { value: "variable", label: "It changes" },
];

function CostForm(props: {
  item: FinanceRecurringObligation & { revision: number };
  account: { name: string; currencyCode: string | null } | undefined;
  today: string | null;
  /** The bill's dates are set, and they carry an amount that a new cost replaces. */
  scheduled: boolean;
  /** The item was paused or cancelled after this form opened. */
  closed: boolean;
}) {
  const { api } = useFinance();
  const write = useFinanceWrite();
  // The statement is made about the version that was open; a refresh never moves it.
  const [{ item, account }] = useState(props);
  const { today } = props;
  const earlier = costStatement(item);
  const [fixedness, setFixedness] = useState<string>(earlier?.fixedness ?? "");
  const [currency, setCurrency] = useState(account?.currencyCode ?? earlier?.currencyCode ?? "");
  const cents = exactCents(item.expectedAmount);
  const [typed, setTyped] = useState(cents === undefined ? "" : (cents / 100).toFixed(2));
  const [typingAmount, setTypingAmount] = useState(false);
  const [asOf, setAsOf] = useState<string | null>(today);
  const [edited, setEdited] = useState(false);
  const edit = <T,>(set: (value: T) => void) => {
    return (value: T) => {
      if (write.locked.current) return;
      set(value);
      setEdited(true);
    };
  };
  const amountCents = parseCents(typed);
  const changed = !!amountCents && cents !== undefined && amountCents !== cents;
  const invalidCurrency = !!currency && !/^[A-Z]{3}$/.test(currency);
  // Money reads as money until the person edits it; the field then holds exactly what they type.
  const amount =
    typingAmount || amountCents === undefined || !currency || invalidCurrency
      ? typed
      : formatMoney(amountCents / 100, currency);
  const wrongCurrency =
    !invalidCurrency && !!currency && !!account?.currencyCode && account.currencyCode !== currency;
  const invalidDate = !!asOf && !isCalendarDate(asOf);
  const futureDate = !!asOf && !invalidDate && !!today && asOf > today;
  const invalid =
    cents === undefined ||
    !amountCents ||
    (fixedness !== "fixed" && fixedness !== "variable") ||
    !/^[A-Z]{3}$/.test(currency) ||
    wrongCurrency ||
    !asOf ||
    invalidDate ||
    !today ||
    futureDate;
  async function save() {
    if (invalid || cents === undefined || !asOf) return;
    const input = {
      operation: "confirm_cost" as const,
      itemType: "obligation" as const,
      itemId: item.id,
      expectedRevision: item.revision,
      expectedAmountCents: cents,
      ...(changed ? { newAmountCents: amountCents } : {}),
      cadence: item.cadence,
      accountId: item.accountId,
      currencyCode: currency,
      fixedness: fixedness as "fixed" | "variable",
      asOf,
    };
    const saved = await write.run(
      input,
      (idempotencyKey) => api.manageFinanceRecurringItem({ ...input, idempotencyKey }),
      {
        loading: "Saving…",
        done: changed ? "Cost changed" : "Cost confirmed",
        conflict: "This bill changed elsewhere. Close and reopen it to confirm the latest version.",
        rejected:
          "Couldn’t save this. Check the amount, currency and date; your entries are still here.",
        unknown:
          "Couldn’t confirm this was saved. Your entries are still here. Check the bill before retrying.",
      },
    );
    if (!saved) return;
    // Upcoming bills leave this one out until its dates are confirmed with the new cost.
    if (changed && props.scheduled)
      router.replace({
        pathname: "/finance-cashflow",
        params: { view: "schedule", kind: "obligation", id: item.id, newCost: "1" },
      });
    else router.back();
  }
  return (
    <CashflowForm
      title={item.displayName}
      saveLabel={changed ? "Save new cost" : "Confirm cost"}
      edited={edited}
      pending={write.pending}
      invalid={invalid || props.closed}
      discard="What you entered has not been saved."
      onSave={() => void save()}
    >
      <Copy secondary>How much does it cost now?</Copy>
      {props.closed && (
        <Copy>
          This bill is now paused, cancelled or unavailable, so its cost can’t be confirmed. Your
          entries are still here; close this form and resume the bill first.
        </Copy>
      )}
      <Card rows>
        <PaddedSurfaceRows>
          {cents !== undefined && (
            <TextRow
              label="How much"
              value={amount}
              onFocus={() => setTypingAmount(true)}
              onBlur={() => setTypingAmount(false)}
              onChangeText={edit(setTyped)}
              editable={!write.pending}
              correction={amountCents ? undefined : "Enter an amount such as 1250.00."}
              keyboardType="decimal-pad"
              placeholder="Required"
            />
          )}
          <SectionItem>
            <FinanceRow
              centered
              title="How often"
              value={cadenceLabel(item.cadence)}
              icon="refresh"
            />
            <FinanceRow
              centered
              title="Account"
              value={account?.name ?? (item.accountId ? "Unavailable" : "None yet")}
              icon="finances"
            />
          </SectionItem>
          <EnumChoice
            label="Does it change?"
            icon="wallet"
            value={fixedness || null}
            valueLabel={fixedness ? undefined : "Choose"}
            disabled={write.pending}
            options={kinds}
            onChange={edit(setFixedness)}
          />
        </PaddedSurfaceRows>
      </Card>
      <MoreOptions open={!account?.currencyCode || !today}>
        <Card rows>
          <PaddedSurfaceRows>
            <TextRow
              label="Currency"
              value={currency}
              onChangeText={(value) => edit(setCurrency)(value.toUpperCase())}
              editable={!write.pending}
              correction={
                invalidCurrency
                  ? "Use a three-letter code such as USD."
                  : wrongCurrency
                    ? `This account is held in ${account?.currencyCode}.`
                    : undefined
              }
              maxLength={3}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="Required"
            />
            <SettingsAccentProvider workspace="finances">
              <DateField
                label="As of"
                dateOnly
                value={asOf}
                onChange={(value) => edit(setAsOf)(value ? value.slice(0, 10) : null)}
              />
            </SettingsAccentProvider>
          </PaddedSurfaceRows>
        </Card>
      </MoreOptions>
      {cents === undefined && (
        <Copy>This bill’s amount isn’t exact to the cent, so its cost can’t be confirmed.</Copy>
      )}
      {invalidDate && <Copy>Enter the date as a calendar date such as 2026-02-01.</Copy>}
      {futureDate && <Copy>The date can’t be in the future.</Copy>}
      {!today && <Copy>Set your account timezone in Settings to choose the date.</Copy>}
      <Copy secondary>
        This tells nohmi what to expect. It doesn’t change anything with the company.
        {changed && props.scheduled ? " Next, you’ll check its dates with the new cost." : ""}
      </Copy>
    </CashflowForm>
  );
}

/** Records what the bill or subscription named by `id` costs, and whether that changes. */
export function FinanceRecurringCost() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { query, accounts, item, account, today } = useRecurringItem("obligation", id);
  const schedules = useRecurringSchedules();
  const settled = useSettled(query, accounts);
  const open =
    item &&
    isObligation(item) &&
    item.kind !== "savings" &&
    (item.status === "active" || item.status === "needs_review");
  // Once the form has opened it stays: a re-read that finds the item paused must not discard
  // the entries. The form then says why it cannot be saved.
  const opened = useRef<Pick<Parameters<typeof CostForm>[0], "item" | "account"> | null>(null);
  if (!opened.current && settled && item && isObligation(item) && open && item.revision)
    opened.current = { item: { ...item, revision: item.revision }, account };
  return (
    <ReadState query={until(query, settled)}>
      <Stack.Screen options={{ title: "Cost" }} />
      <ReadState query={accounts}>
        {opened.current ? (
          <CostForm
            {...opened.current}
            today={today}
            closed={!open}
            scheduled={
              !!latestSchedule(schedules.data, { kind: "obligation", id: opened.current.item.id })
            }
          />
        ) : (
          <FinanceScreen editor title="Cost">
            <Copy secondary>This recurring item is unavailable.</Copy>
          </FinanceScreen>
        )}
      </ReadState>
    </ReadState>
  );
}
