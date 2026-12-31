import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  addDays,
  type FinanceAccount,
  type FinanceSetupAddBillCadence,
  type FinanceTransaction,
  financeBillMerchantKey,
  financeSetupNextDateAfter,
  shopName,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import Svg, { G, Rect, Text as SvgText } from "react-native-svg";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { inOwnApp } from "../../navigation/app-words";
import { useTheme } from "../../theme";
import { BigInput } from "../tasks/create-page";
import { chipWrap, PageChip } from "../tasks/page-parts";
import { MoneyCreatePage } from "./create-page";
import { useCurrentSession } from "./current-session";
import { useFinance } from "./data";
import { wholeMoney } from "./money-pictures";
import { confirmedRejection, rejectionReason } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { addBillCadences } from "./setup-add-bill";
import { IconTile, iconTone, moneyTone, namedIcon, SheetNote, SheetRow, SheetRows } from "./sheet";

type Charge = FinanceTransaction;
export type BillMatch = { key: string; name: string; latest: Charge; charges: Charge[] };

/** Settled charges by shop and account, whatever each one cost, the latest shop first. */
export function billMatches(items: readonly Charge[], synced: ReadonlySet<string>): BillMatch[] {
  const matches = new Map<string, BillMatch>();
  for (const item of [...items].sort((a, b) => b.date.localeCompare(a.date))) {
    if (item.direction !== "expense" || item.pending || !synced.has(item.accountId)) continue;
    const key = JSON.stringify([
      item.accountId,
      item.currencyCode,
      item.merchantId ?? financeBillMerchantKey(item.merchant),
    ]);
    const match = matches.get(key);
    if (match) match.charges.push(item);
    else matches.set(key, { key, name: shopName(item.merchant), latest: item, charges: [item] });
  }
  return [...matches.values()];
}

/** Every charge a shop made since `from`. The search that found the shop reads only its first page. */
async function everyCharge(
  api: Pick<PersonalOsApiClient, "listFinanceTransactions">,
  { key, latest }: BillMatch,
  from: string,
) {
  const items: Charge[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.listFinanceTransactions({
      accountId: latest.accountId,
      // Without a known shop its other spellings can only be found among all the charges.
      ...(latest.merchantId ? { merchantIds: [latest.merchantId] } : {}),
      ...(cursor ? { cursor } : {}),
      from,
      limit: 200,
    });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return (
    billMatches(items, new Set([latest.accountId])).find((match) => match.key === key)?.charges ??
    []
  );
}

/** The last six months a shop charged in, oldest first; a month without a charge stays empty. */
export function billMonths(charges: readonly Charge[], asOf: string) {
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date(
      Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)) - 6 + index, 1, 12),
    );
    const month = date.toISOString().slice(0, 7);
    return {
      month,
      label: date.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      amount: charges
        .filter((charge) => charge.date.startsWith(month))
        .reduce((sum, charge) => sum + Math.abs(charge.amount), 0),
    };
  });
}

const ordinal = (day: number) => {
  const end =
    day % 100 > 10 && day % 100 < 14 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  return `${day}${end}`;
};
/** "on the 24th", or the date when the day alone would not say when. */
export function onDay(cadence: FinanceSetupAddBillCadence, next: string | null) {
  if (!next) return undefined;
  if (cadence === "monthly") return `on the ${ordinal(Number(next.slice(8, 10)))}`;
  return `next ${formatLocalDate(next)}`;
}
const chartWidth = 354;
const chartHeight = 104;

/** What it cost each month, so a real bill looks like one before it is added. */
function BillBars({ months }: { months: ReturnType<typeof billMonths> }) {
  const t = useTheme();
  const most = Math.max(...months.map((month) => month.amount));
  if (!(most > 0)) return null;
  const latest = months.findLastIndex((month) => month.amount > 0);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={months
        .map(({ label, amount }) => `${label} ${amount ? wholeMoney(amount) : "nothing"}`)
        .join(", ")}
    >
      <Svg width="100%" height={chartHeight} viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
        {months.map(({ month, label, amount }, index) => {
          const x = 4 + index * 59;
          const height = Math.max(amount ? 6 : 0, (amount / most) * 70);
          return (
            <G key={month}>
              {height > 0 && (
                <Rect
                  x={x}
                  y={74 - height}
                  width={48}
                  height={height}
                  rx={Math.min(10, height / 2)}
                  fill={moneyTone.gold}
                  opacity={index === latest ? 1 : 0.45}
                />
              )}
              <SvgText x={x + 24} y={94} textAnchor="middle" fontSize={13} fill={t.ink}>
                {label}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

/** A new bill on iPhone, made from the person's own charges. */
export function NewBill({
  asOf,
  accounts,
}: {
  asOf: string;
  /** Linked accounts, the only ones nohmi can watch for the next charge. */
  accounts: readonly Pick<FinanceAccount, "id" | "name">[];
}) {
  const t = useTheme();
  const { api, owner, timezone } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<BillMatch | null>(null);
  const [cadence, setCadence] = useState<FinanceSetupAddBillCadence>("monthly");
  const [basis, setBasis] = useState<"variable" | "fixed" | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [pending, setPending] = useState(false);
  const request = useRef<{ slot: string; key: string } | null>(null);
  const leave = useDirtyDismiss(!!picked, pending);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const from = addDays(asOf, -366);
  const search = useQuery({
    queryKey: ["finances", owner, "bill-search", term],
    queryFn: () =>
      api.listFinanceTransactions({
        ...(term ? { search: term } : {}),
        from,
        limit: 200,
      }),
    enabled: !!owner,
  });
  const matches = billMatches(search.data?.items ?? [], new Set(accounts.map(({ id }) => id)));
  // Something charged once this year is hardly a bill, so repeats are offered first.
  const offered = [...matches]
    .sort((a, b) => Number(b.charges.length > 1) - Number(a.charges.length > 1))
    .slice(0, 6);

  const history = useQuery({
    queryKey: ["finances", owner, "bill-history", picked?.key, from],
    queryFn: () => (picked ? everyCharge(api, picked, from) : []),
    enabled: !!owner && !!picked,
  });

  const charges = history.data?.length ? history.data : (picked?.charges ?? []);
  const latest = picked?.latest;
  const amount = latest ? Math.abs(latest.amount) : null;
  const varies = new Set(charges.map((charge) => charge.amount)).size > 1;
  const chosenBasis = basis ?? (varies ? "variable" : "fixed");
  const next = latest ? financeSetupNextDateAfter(latest.date, cadence, asOf) : null;

  // Counted from part of the year these would be wrong, so they wait for all of it.
  const found = history.isPending
    ? "Looking through its charges…"
    : history.isError
      ? "I couldn’t read its earlier charges."
      : charges.length > 1
        ? `Found ${charges.length} charges in the last year. The latest was on the ${ordinal(Number(charges[0]?.date.slice(8, 10)))}.`
        : `Found one charge, on ${formatLocalDate(charges[0]?.date ?? asOf)}.`;

  /** Says whether the amount changes. True when nothing more had to be recorded. */
  async function recordBasis(
    bill: Awaited<ReturnType<typeof api.addFinanceSetupBill>>["bill"],
  ): Promise<boolean> {
    if (!bill.nextDate || !timezone || !bill.currencyCode || bill.cadence === "irregular")
      return false;
    const schedules = await api.listFinanceRecurringSchedules();
    const replaced = new Set(schedules.map((schedule) => schedule.supersedesId));
    const before = schedules.find(
      (schedule) =>
        schedule.source.kind === "obligation" &&
        schedule.source.id === bill.id &&
        !replaced.has(schedule.id),
    );
    if (before?.amountBasis === chosenBasis) return true;
    const result = await api.confirmFinanceRecurringSchedule({
      source: { kind: "obligation", id: bill.id },
      accountId: bill.accountId ?? null,
      cadence: bill.cadence,
      timezone,
      anchorLocalDate: bill.nextDate,
      effectiveFrom: bill.nextDate,
      semimonthlyDays: null,
      amountBasis: chosenBasis,
      amountCents: bill.amountCents,
      currencyCode: bill.currencyCode,
      expectedSourceRevision: bill.revision,
      supersedesId: before?.id ?? null,
      idempotencyKey: randomUUID(),
    });
    return result.outcome !== "failed";
  }

  async function save() {
    if (!picked || !latest || pending) return;
    const slot = `${latest.id}:${cadence}`;
    if (request.current?.slot !== slot) request.current = { slot, key: randomUUID() };
    setPending(true);
    const id = actionToast(`Adding ${picked.name}…`).loading();
    const refresh = () => void client.invalidateQueries({ queryKey: ["finances", owner] });
    try {
      const { bill, restored } = await api.addFinanceSetupBill({
        idempotencyKey: request.current.key,
        transactionId: latest.id,
        cadence,
      });
      request.current = null;
      const said = await recordBasis(bill).catch(() => false);
      refresh();
      if (!current()) return void dismissToast(id);
      const undo = async () => {
        const undoing = actionToast("Undoing…").loading();
        try {
          // Saying how exact it is made a newer version of the bill.
          const latestBill = (await api.listFinanceRecurringObligations()).find(
            (item) => item.id === bill.id,
          );
          const result = await api.updateFinanceRecurringObligation(bill.id, {
            expectedRevision: latestBill?.revision ?? bill.revision,
            status: "cancelled",
          });
          if ("status" in result && !("id" in result) && result.status !== "applied")
            actionToast(
              `Not undone. It needs your review${inOwnApp("finances", "", " in Finances")}.`,
            ).error({ id: undoing });
          else actionToast(`${bill.name} is no longer a bill`).success({ id: undoing });
        } catch (error) {
          actionToast(
            confirmedRejection(error)
              ? `Not undone.${rejectionReason(error)}`
              : "Couldn’t confirm it was undone. Check your bills.",
          ).error({ id: undoing });
        } finally {
          refresh();
        }
      };
      actionToast(
        `${restored ? "Brought back" : "Added"} ${bill.name}${
          said
            ? ""
            : `. I couldn’t save that ${chosenBasis === "fixed" ? "it’s exactly this much" : "the amount changes"}.`
        }`,
      ).success({
        id,
        action: { label: "Undo", onClick: () => void undo() },
      });
      leave();
      router.back();
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) request.current = null;
      if (!current()) return void dismissToast(id);
      actionToast(
        rejected
          ? `Not added.${rejectionReason(error)}`
          : "Couldn’t confirm it was added. Try again; it won’t be added twice.",
      ).error({ id });
    } finally {
      if (current()) setPending(false);
    }
  }

  return (
    <MoneyCreatePage
      title="New bill"
      onClose={() => router.back()}
      action={{
        label: "Add bill",
        disabled: !picked || history.isPending || pending,
        onPress: () => void save(),
      }}
    >
      <BigInput
        label="Bill"
        placeholder="Electric"
        editable={!pending}
        value={text}
        onChangeText={(value) => {
          setText(value);
          setPicked(null);
          setBasis(null);
        }}
      />
      {picked && latest && amount !== null ? (
        <>
          <Text
            adjustsFontSizeToFit
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={{ color: t.ink, fontSize: 52, fontWeight: "700", letterSpacing: -2 }}
          >
            {Number.isInteger(amount) || chosenBasis === "variable"
              ? wholeMoney(amount, latest.currencyCode ?? "USD")
              : formatMoney(amount, latest.currencyCode)}
          </Text>
          <View style={chipWrap}>
            <PageChip
              label="About"
              on={chosenBasis === "variable"}
              disabled={pending}
              onPress={() => setBasis("variable")}
            />
            <PageChip
              label="Exactly"
              on={chosenBasis === "fixed"}
              disabled={pending}
              onPress={() => setBasis("fixed")}
            />
          </View>
          <SheetRows>
            <SheetRow
              title={addBillCadences.find((item) => item.key === cadence)?.label ?? ""}
              value={onDay(cadence, next)}
              leading={<IconTile icon="refresh" tone={moneyTone.brown} />}
              accessibilityHint="Changes how often it repeats"
              onPress={() => setChoosing(!choosing)}
            />
            {choosing && (
              <View style={[chipWrap, { padding: 16 }]}>
                {addBillCadences.map((item) => (
                  <PageChip
                    key={item.key}
                    raised
                    label={item.label}
                    on={item.key === cadence}
                    disabled={pending}
                    onPress={() => {
                      setCadence(item.key);
                      setChoosing(false);
                    }}
                  />
                ))}
              </View>
            )}
            <SheetRow
              title="Paid from"
              value={accounts.find((account) => account.id === latest.accountId)?.name}
              leading={<IconTile icon="wallet" tone={moneyTone.green} />}
            />
          </SheetRows>
          {history.isSuccess && <BillBars months={billMonths(charges, asOf)} />}
          <SheetNote>{found}</SheetNote>
        </>
      ) : (
        <>
          <SheetRows>
            {offered.map((match) => (
              <SheetRow
                key={match.key}
                title={match.name}
                detail={
                  match.charges.length > 1 && !search.data?.nextCursor
                    ? `${match.charges.length} charges, last on ${formatLocalDate(match.latest.date)}`
                    : formatLocalDate(match.latest.date)
                }
                value={formatMoney(Math.abs(match.latest.amount), match.latest.currencyCode)}
                leading={
                  <IconTile
                    icon={namedIcon(match.name, "receipt")}
                    tone={iconTone(namedIcon(match.name, "receipt"))}
                  />
                }
                onPress={() => {
                  setPicked(match);
                  setText(match.name);
                }}
              />
            ))}
          </SheetRows>
          <SheetNote>
            {search.isPending
              ? "Looking through your charges…"
              : search.isError
                ? "I couldn’t read your charges. Check your connection and try again."
                : offered.length
                  ? "Pick the charge that repeats."
                  : term
                    ? `No charge in the last year says “${term}”.`
                    : "No settled charges yet."}
          </SheetNote>
        </>
      )}
    </MoneyCreatePage>
  );
}
