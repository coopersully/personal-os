import {
  type AddFinanceSetupBillResult,
  addDays,
  type FinanceSetupAddBillCadence,
  type FinanceTransaction,
  financeSetupNextDateAfter,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { categoryLabel } from "./category-presentation";
import { useCurrentSession } from "./current-session";
import { useFinance } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { Chips, Hint, Lead, Page, type PageProps, Question, Stack } from "./setup-pieces";

type Common = Omit<PageProps, "title" | "next" | "nextLabel" | "children" | "secondary">;

export const addBillCadences: readonly { key: FinanceSetupAddBillCadence; label: string }[] = [
  { key: "weekly", label: "Every week" },
  { key: "biweekly", label: "Every 2 weeks" },
  { key: "monthly", label: "Every month" },
  { key: "quarterly", label: "Every 3 months" },
  { key: "yearly", label: "Every year" },
];

import { financeBillMerchantKey } from "@personal-os/domain";
export type ChargeGroup = {
  key: string;
  latest: FinanceTransaction;
  count: number;
};

/**
 * Settled spending from synced accounts, one row per account, currency, amount and merchant with its latest charge first.
 * Server matching decides what is linked; this only keeps the list short.
 */
export function chargeGroups(
  items: readonly FinanceTransaction[],
  synced: ReadonlySet<string>,
): ChargeGroup[] {
  const groups = new Map<string, ChargeGroup>();
  for (const item of items) {
    if (item.direction !== "expense" || item.pending || !synced.has(item.accountId)) continue;
    const key = JSON.stringify([
      item.accountId,
      item.currencyCode,
      item.merchantId ?? financeBillMerchantKey(item.merchant),
      item.amount,
    ]);
    const group = groups.get(key);
    if (!group) groups.set(key, { key, latest: item, count: 1 });
    else {
      group.count += 1;
      if (item.date > group.latest.date) group.latest = item;
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.latest.date.localeCompare(a.latest.date) || a.key.localeCompare(b.key),
  );
}

/**
 * Add another bill: search the person's own charges, tap one, say how often it repeats.
 * nohmi fills in the amount, next date and category from the charges themselves.
 */
export function AddBillStep({
  common,
  asOf,
  synced,
  categories,
  added,
  refresh,
  cancel,
}: {
  common: Common;
  asOf: string;
  synced: ReadonlySet<string>;
  categories: readonly { id: string; name: string }[];
  added: (result: AddFinanceSetupBillResult) => void;
  refresh: () => void;
  cancel: () => void;
}) {
  const { api, owner } = useFinance();
  const current = useCurrentSession();
  const t = useTheme();
  const [text, setText] = useState("");
  const [term, setTerm] = useState("");
  const [picked, setPicked] = useState<ChargeGroup | null>(null);
  const [cadence, setCadence] = useState<FinanceSetupAddBillCadence | null>(null);
  const [pending, setPending] = useState(false);
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);

  const search = useQuery({
    queryKey: ["finances", owner, "setup-bill-search", term],
    queryFn: () =>
      api.listFinanceTransactions({
        ...(term ? { search: term } : {}),
        from: addDays(asOf, -366),
        limit: 200,
      }),
    enabled: picked === null,
  });
  const groups = search.data ? chargeGroups(search.data.items, synced) : [];
  const category = (id: string | null | undefined) =>
    categories.find((row) => row.id === id)?.name ?? null;

  async function add() {
    if (!picked || !cadence || pending) return;
    const slot = `${owner}:${picked.latest.id}:${cadence}`;
    const key = keys.current.get(slot) ?? randomUUID();
    keys.current.set(slot, key);
    setPending(true);
    const name = picked.latest.merchant;
    const id = actionToast(`Adding ${name}…`).loading();
    try {
      const result = await api.addFinanceSetupBill({
        idempotencyKey: key,
        transactionId: picked.latest.id,
        cadence,
      });
      keys.current.delete(slot);
      if (!current()) return void dismissToast(id);
      added(result);
      let used = false;
      actionToast(
        `${result.restored ? "Brought back" : "Added"} ${result.bill.name} as a bill`,
      ).success({
        id,
        action: {
          label: "Undo",
          onClick: () => {
            if (used) return;
            used = true;
            void undo(result);
          },
        },
      });
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) keys.current.delete(slot);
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

  async function undo(result: AddFinanceSetupBillResult) {
    const id = actionToast("Undoing…").loading();
    try {
      const outcome = await api.updateFinanceRecurringObligation(result.bill.id, {
        expectedRevision: result.bill.revision,
        status: "cancelled",
      });
      if ("status" in outcome && !("id" in outcome) && outcome.status !== "applied")
        throw new NeedsReview();
      actionToast(`${result.bill.name} is no longer a bill`).success({ id });
    } catch (error) {
      actionToast(
        error instanceof NeedsReview
          ? `Not undone. It needs your review${inOwnApp("finances", "", " in Finances")}.`
          : confirmedRejection(error)
            ? `Not undone.${rejectionReason(error)}`
            : `Couldn’t confirm it was undone. Check ${inOwnApp("finances", "Settings", "Settings › Finances")}.`,
      ).error({ id });
    } finally {
      // This page has closed by now; the flow re-reads the draft whatever the outcome.
      refresh();
    }
  }

  if (picked) {
    const latest = picked.latest;
    const categoryName = category(latest.categoryId);
    const next = cadence ? financeSetupNextDateAfter(latest.date, cadence, asOf) : null;
    const earlier = picked.count - 1;
    return (
      <Page
        {...common}
        title="Add a bill"
        back={() => {
          setPicked(null);
          setCadence(null);
        }}
        backLabel="Back"
        secondary={cancel}
        secondaryLabel="Cancel"
        next={() => void add()}
        nextLabel="Add bill"
        disabled={common.disabled || pending || cadence === null}
      >
        <Lead>{`How often does ${latest.merchant} charge you?`}</Lead>
        <Hint>nohmi uses this to know when the next one is due and how much to keep for it.</Hint>
        <Chips
          options={addBillCadences}
          selected={cadence}
          onSelect={(key) => setCadence(key as FinanceSetupAddBillCadence)}
        />
        <Stack>
          <Fact label="Amount" value={formatMoney(Math.abs(latest.amount), latest.currencyCode)} />
          <Fact label="Next" value={next ? formatLocalDate(next) : "Pick how often"} />
          <Fact
            label="Category"
            value={categoryName ? categoryLabel(categoryName) : "No category yet"}
          />
          <Fact label="Earlier charges" value={earlier ? `${earlier} this year` : "None found"} />
        </Stack>
        <Hint>
          From your charge on {formatLocalDate(latest.date)}. nohmi checks similar charges on this
          account against the schedule you picked.
        </Hint>
      </Page>
    );
  }

  return (
    <Page
      {...common}
      title="Add a bill"
      back={cancel}
      backLabel="Back"
      secondary={cancel}
      secondaryLabel="Cancel"
      next={cancel}
      nextLabel="Done"
    >
      <Lead>Which charge is a bill?</Lead>
      <Hint>
        Find one charge from a bill nohmi missed. nohmi copies its amount and works out when the
        next one is due.
      </Hint>
      <Question title="Search your charges" detail="From your linked accounts, over the last year">
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.sm,
            borderWidth: 1,
            borderColor: t.line,
            borderRadius: 12,
            paddingHorizontal: 12,
            minHeight: 44,
          }}
        >
          <Icon name="search" size={18} color={t.secondary} />
          <TextInput
            accessibilityLabel="Search your charges"
            placeholder="Merchant"
            placeholderTextColor={t.secondary}
            value={text}
            onChangeText={setText}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, color: t.ink, fontSize: 16, minHeight: 44 }}
          />
        </View>
      </Question>
      {search.isPending ? (
        <ActivityIndicator accessibilityLabel="Searching your charges" />
      ) : search.isError ? (
        <Hint>Couldn’t search your charges. Check your connection and try again.</Hint>
      ) : groups.length === 0 ? (
        <Hint>{term ? `No charges match “${term}”.` : "No settled charges yet."}</Hint>
      ) : (
        <View style={{ gap: spacing.sm }}>
          {groups.map((group) => (
            <Pressable
              key={group.key}
              accessibilityRole="button"
              accessibilityLabel={`${group.latest.merchant}, ${formatMoney(Math.abs(group.latest.amount), group.latest.currencyCode)} on ${formatLocalDate(group.latest.date)}`}
              onPress={() => setPicked(group)}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: spacing.md,
                minHeight: 56,
                paddingHorizontal: spacing.md,
                borderRadius: 14,
                backgroundColor: t.surface,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
                  {group.latest.merchant}
                </Text>
                <Text style={{ color: t.secondary, fontSize: 14 }}>
                  {[
                    formatLocalDate(group.latest.date),
                    category(group.latest.categoryId),
                    group.count > 1 ? `${group.count} charges` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Text style={{ color: t.ink, fontSize: 16 }}>
                {formatMoney(Math.abs(group.latest.amount), group.latest.currencyCode)}
              </Text>
              <Chevron />
            </Pressable>
          ))}
        </View>
      )}
    </Page>
  );
}

class NeedsReview extends Error {}

function Fact({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: spacing.md }}>
      <Text style={{ color: t.secondary, fontSize: 15 }}>{label}</Text>
      <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600", flexShrink: 1 }}>{value}</Text>
    </View>
  );
}
