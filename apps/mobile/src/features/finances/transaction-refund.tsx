import { ApiClientError } from "@personal-os/api-client";
import type { FinanceTransaction, FinanceTransactionQuery } from "@personal-os/domain";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { editorDismissOptions } from "../../components/editor-header";
import { useFinance } from "./data";
import { confirmedRejection } from "./mutations";
import { formatLocalDate, formatMoney } from "./presentation";
import { shopName } from "./shops";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

/** Whether money in could still be linked to the purchase it pays back. */
export function canBeRefund(item: FinanceTransaction) {
  return (
    !item.pending &&
    !!item.editRevision &&
    (item.providerDirection ?? item.direction) === "income" &&
    !linked(item)
  );
}

const daysBefore = (date: string, days: number) => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
};

const linked = (item: FinanceTransaction) =>
  item.reconciliationStatus === "matched" || item.reconciliationStatus === "confirmed";

function usePurchases(
  record: FinanceTransaction,
  filters: Partial<FinanceTransactionQuery>,
  enabled = true,
) {
  const { api, owner } = useFinance();
  const query = useInfiniteQuery({
    meta: { scopedReadFeedback: true },
    queryKey: ["finances", owner, "refund-purchases", record.id, filters],
    enabled: !!owner && enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.listFinanceTransactions({
        flow: "out",
        // A refund is never larger than its purchase, and never earlier.
        minAmount: record.amount,
        pending: false,
        to: record.date,
        limit: 50,
        ...filters,
        cursor: pageParam,
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const items = (query.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => !!item.editRevision && !linked(item));
  return { query, items };
}

/** Points out a deposit that returns exactly one earlier purchase from the same shop. */
export function RefundSuggestion({ record }: { record: FinanceTransaction }) {
  const shop = shopName(record.merchant);
  const { query, items } = usePurchases(
    record,
    {
      ...(record.merchantId ? { merchantIds: [record.merchantId] } : { search: shop }),
      maxAmount: record.amount,
      from: daysBefore(record.date, 90),
    },
    canBeRefund(record),
  );
  // Several equal purchases have no obvious answer; the menu still offers the full list.
  if (!canBeRefund(record) || query.hasNextPage || items.length !== 1 || !items[0]) return null;
  return (
    <FinanceRow
      title="Is this a refund?"
      subtitle={`It matches ${formatMoney(items[0].amount, items[0].currencyCode ?? "USD")} at ${shop} on ${formatLocalDate(items[0].date)}. It counts as income until you link it.`}
      icon="receipt"
      onPress={() =>
        router.push({
          pathname: "/finance-transaction-edit",
          params: { id: record.id, field: "refund" },
        })
      }
    />
  );
}

/** Picks the purchase a deposit refunds. Linking the two takes it out of income. */
export function TransactionRefund({ record }: { record: FinanceTransaction }) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const attempt = useRef<{ identity: string; key: string } | null>(null);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const shop = shopName(record.merchant);
  const same = usePurchases(
    record,
    record.merchantId ? { merchantIds: [record.merchantId] } : { search: shop },
  );
  const recent = usePurchases(record, { from: daysBefore(record.date, 90) });
  const shown = new Set(same.items.map((item) => item.id));
  const others = recent.items.filter((item) => !shown.has(item.id));

  async function link(purchase: FinanceTransaction) {
    if (!owner || !record.editRevision || !purchase.editRevision || busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Marking as a refund…").loading();
    const expectedEdits = [purchase, record].map((item) => ({
      transactionId: item.id,
      expectedEditRevision: item.editRevision as string,
      expectedTransactionUpdatedAt: item.updatedAt,
    }));
    // An unconfirmed link keeps its key, so trying again cannot act twice.
    const identity = JSON.stringify([owner, expectedEdits]);
    if (attempt.current?.identity !== identity) attempt.current = { identity, key: randomUUID() };
    try {
      const result = await api.linkFinanceTransactions({
        idempotencyKey: attempt.current.key,
        relationship: "refund",
        rationale: "Marked as a refund of this purchase.",
        transactionIds: [purchase.id, record.id],
        expectedEdits,
      });
      if (active.current !== owner) return void dismissToast(id);
      attempt.current = null;
      if (result.outcome === "completed") {
        actionToast("Marked as a refund").success({ id });
        router.back();
      } else if (result.outcome === "failed")
        actionToast(result.communication.headline).error({ id });
      else actionToast(result.communication.headline).info({ id });
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      if (confirmedRejection(error)) attempt.current = null;
      actionToast(
        error instanceof ApiClientError && error.status === 409
          ? "One of these is already linked or has changed. Nothing was marked."
          : confirmedRejection(error)
            ? "Couldn’t mark this as a refund. Nothing changed."
            : "Couldn’t confirm the refund. Check the transaction before trying again.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
      // Closing the page does not undo a link the server saved.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }

  const money = (item: FinanceTransaction) => formatMoney(item.amount, item.currencyCode ?? "USD");
  const row = (item: FinanceTransaction) => (
    <FinanceRow
      key={item.id}
      title={shopName(item.merchant)}
      subtitle={formatLocalDate(item.date)}
      value={money(item)}
      icon="receipt"
      onPress={
        pending
          ? undefined
          : () =>
              Alert.alert(
                `Refund of ${shopName(item.merchant)}?`,
                `${money(record)} back on the ${money(item)} purchase from ${formatLocalDate(item.date)}. It stops counting as income and comes off your spending.`,
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Mark as refund", onPress: () => void link(item) },
                ],
              )
      }
    />
  );
  const section = (
    title: string,
    query: ReturnType<typeof usePurchases>["query"],
    items: FinanceTransaction[],
  ) => (
    <Section title={title}>
      <ReadState query={query}>
        <Card rows={items.length > 0 || query.hasNextPage}>
          {items.map(row)}
          {query.hasNextPage ? (
            <FinanceRow
              title={query.isFetchingNextPage ? "Loading…" : "Show more"}
              icon="views"
              onPress={query.isFetchingNextPage ? undefined : () => void query.fetchNextPage()}
            />
          ) : (
            !items.length && <Copy secondary>No purchase here is large enough.</Copy>
          )}
        </Card>
      </ReadState>
    </Section>
  );
  return (
    <>
      <Stack.Screen
        options={{
          title: "Refund",
          ...editorDismissOptions({ label: "Close", onPress: () => router.back() }),
        }}
      />
      <FinanceScreen editor title="Which purchase was refunded?">
        {canBeRefund(record) ? (
          <>
            <Copy secondary>
              {`${shop} sent ${money(record)} on ${formatLocalDate(record.date)}.`}
            </Copy>
            {section(`From ${shop}`, same.query, same.items)}
            {section("Other purchases in the 90 days before", recent.query, others)}
          </>
        ) : (
          <Copy secondary>This transaction can’t be marked as a refund.</Copy>
        )}
      </FinanceScreen>
    </>
  );
}
