import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { toast } from "sonner-native";
import { Action, Actions, Group } from "../../components/forms/form-rows";
import { TextRow } from "./account-editor";
import { cashflowPage, useCashflowAccounts } from "./cashflow-data";
import { useFinance, useFinanceRead } from "./data";
import { confirmedRejection, parseBalance, rejectionReason } from "./mutations";
import { EmptyRegion, Heading, TransactionGlyph } from "./pieces";
import { formatLocalDate, formatMoney, upcomingScope } from "./presentation";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section, Segments } from "./ui";

const dollars = (minor: number) => minor / 100;

/** Why the outlook cannot be worked out, in words the person can act on. */
const reasonWords: Record<string, string> = {
  balance_basis_unavailable: "Confirm a starting balance for your spending accounts.",
  stale_balance: "Your confirmed balance has expired. Confirm it again.",
  invalid_balance_basis: "Confirm your starting balance again.",
  actual_review_required: "Some transactions need a review first.",
  unconfirmed_schedule: "Some bills or income need their schedule confirmed.",
  unknown_amount: "Some bills or income have no amount yet.",
  next_payday_unavailable: "nohmi doesn’t know when your next payday is.",
  income_selection_required: "Choose the paycheck the outlook runs to.",
  mixed_currency: "Your accounts use more than one currency.",
  unsupported_currency: "One of your accounts uses an unsupported currency.",
};

/**
 * Plan › Cash flow › Until payday: the balance expected on the next payday and the lowest point
 * before it, worked out by the server from a starting balance the person confirmed. It is never
 * guessed: when a fact is missing it says which, with the way to supply it.
 */
export function PaydayOutlook() {
  const { timezone } = useFinance();
  const range = timezone ? upcomingScope(timezone) : null;
  const [income, setIncome] = useState<string | null>(null);
  const streams = useFinanceRead(["income-streams"], (api) => api.listFinanceIncomeStreams());
  const accounts = useCashflowAccounts();
  const query = useFinanceRead(
    ["cashflow-projection", range, income],
    (api) =>
      api.getFinanceCashflowProjection({
        from: range?.from ?? "",
        to: range?.to ?? "",
        selectedIncomeStreamId: income,
      }),
    !!range,
  );
  const projection = query.data?.projection;
  const active = (streams.data ?? []).filter((stream) => stream.status === "active");
  const cash = (accounts.data?.accounts ?? []).filter(
    (account) => account.kind === "cash" && account.includeInPlanning,
  );
  const reasons =
    projection?.status === "unavailable"
      ? [...new Set(projection.reasons.map((reason) => reason.code))]
      : [];
  const needsBalance = reasons.some((code) =>
    ["balance_basis_unavailable", "stale_balance", "invalid_balance_basis"].includes(code),
  );
  return (
    <Section title="Until payday">
      {active.length > 1 && (
        <Segments
          value={active.find((stream) => stream.id === income)?.displayName ?? "Next paycheck"}
          options={["Next paycheck", ...active.map((stream) => stream.displayName)]}
          onChange={(name) => setIncome(active.find((s) => s.displayName === name)?.id ?? null)}
        />
      )}
      <ReadState query={query}>
        {projection?.status === "estimated" ? (
          <Card rows>
            <FinanceRow
              title={`On payday, ${formatLocalDate(projection.endLocalDate)}`}
              value={formatMoney(
                dollars(projection.endingBalanceMinorUnits),
                projection.currencyCode,
              )}
              valueTone={projection.endingBalanceMinorUnits < 0 ? "negative" : undefined}
              icon="calendar"
            />
            <FinanceRow
              title="Lowest point"
              subtitle={formatLocalDate(projection.lowestEndOfDayBalance.localDate)}
              value={formatMoney(
                dollars(projection.lowestEndOfDayBalance.amountMinorUnits),
                projection.currencyCode,
              )}
              valueTone={
                projection.protectedFloor.status === "confirmed" &&
                projection.protectedFloor.belowFloorAtEndOfDay
                  ? "negative"
                  : undefined
              }
              icon="target"
            />
            {projection.protectedFloor.status === "confirmed" && (
              <FinanceRow
                title="Above your floor"
                value={formatMoney(
                  dollars(projection.protectedFloor.lowestEndOfDayMarginMinorUnits),
                  projection.currencyCode,
                )}
                valueTone={
                  projection.protectedFloor.lowestEndOfDayMarginMinorUnits < 0
                    ? "negative"
                    : "positive"
                }
                icon="wallet"
              />
            )}
          </Card>
        ) : projection ? (
          <EmptyRegion>
            {reasons.map((code) => reasonWords[code] ?? code.replaceAll("_", " ")).join(" ")}
          </EmptyRegion>
        ) : null}
      </ReadState>
      {(needsBalance || projection?.status === "estimated") && cash.length > 0 && (
        <>
          <Heading title="Starting balances" />
          <Card rows>
            {cash.map((account) => (
              <FinanceRow
                key={account.id}
                title={account.name}
                subtitle="Confirm what the bank shows now"
                leading={<TransactionGlyph icon="wallet" />}
                onPress={() => cashflowPage("balance", { account: account.id })}
              />
            ))}
          </Card>
        </>
      )}
    </Section>
  );
}

type Reflection = "included" | "not_included";
const validity = { "1 day": 1, "3 days": 3, "1 week": 7 } as const;

/**
 * Confirms the balance an account shows right now, and which of its recent movements that
 * balance already includes. Nothing is inferred: every listed movement needs an answer.
 */
export function BalanceBasisScreen() {
  const { account: accountId } = useLocalSearchParams<{ account?: string }>();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const sources = useFinanceRead(
    ["balance-sources", accountId],
    (api) => api.listFinanceBalanceBasisSources({ accountIds: accountId ? [accountId] : [] }),
    !!accountId,
  );
  const bases = useFinanceRead(
    ["balance-bases", accountId],
    (api) => api.listFinanceBalanceBases(accountId ? [accountId] : []),
    !!accountId,
  );
  const [kind, setKind] = useState<"Current" | "Available">("Current");
  const [amount, setAmount] = useState("");
  const [floor, setFloor] = useState("");
  const [valid, setValid] = useState<keyof typeof validity>("1 day");
  const [reflections, setReflections] = useState<Record<string, Reflection>>({});
  const [pending, setPending] = useState(false);
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const account = sources.data?.accounts.find((item) => item.id === accountId);
  const movements = (sources.data?.transactions ?? []).filter(
    (item) => item.accountId === accountId,
  );
  const previous = bases.data?.find((basis) => basis.accountId === accountId) ?? null;
  const balance = parseBalance(amount);
  const floorValue = floor.trim() ? parseBalance(floor) : null;
  const complete = sources.data?.coverage.complete === true && !sources.data.coverage.truncated;
  const ready =
    !!account &&
    complete &&
    typeof balance === "number" &&
    floorValue !== undefined &&
    (floorValue === null || floorValue >= 0) &&
    movements.every((item) => reflections[item.id]);

  async function save() {
    if (!account || !ready || pending || typeof balance !== "number") return;
    setPending(true);
    const asOf = new Date();
    const until = new Date(asOf.getTime() + validity[valid] * 86_400_000);
    const changes = {
      accountId: account.id,
      expectedAccountRevision: account.accountRevision,
      expectedBasisRevision: previous?.basisRevision ?? 0,
      kind: kind === "Current" ? ("current" as const) : ("available" as const),
      amountCents: Math.round(balance * 100),
      currencyCode: account.currencyCode ?? "USD",
      asOf: asOf.toISOString(),
      validUntil: until.toISOString(),
      protectedFloorCents: floorValue === null ? null : Math.round(floorValue * 100),
      reflections: movements.map((item) => ({
        transactionId: item.id,
        transactionRevision: item.transactionRevision,
        reimbursementRelationshipRevision: item.reimbursementRelationshipRevision,
        reflection: reflections[item.id] as Reflection,
      })),
    };
    // The same statement retried keeps its key, so a lost response is never recorded twice.
    const payload = JSON.stringify({ ...changes, asOf: null, validUntil: null });
    if (attempt.current?.payload !== payload) attempt.current = { payload, key: randomUUID() };
    const id = toast.loading("Confirming balance…");
    try {
      const result = await api.confirmFinanceBalanceBasis({
        ...changes,
        idempotencyKey: attempt.current.key,
      });
      if ("status" in result && result.status !== "applied") {
        toast.info("Not recorded yet. It waits for your approval in Needs you.", { id });
      } else {
        toast.success("Balance confirmed", { id });
        router.back();
      }
    } catch (error) {
      if (confirmedRejection(error)) attempt.current = null;
      toast.error(
        confirmedRejection(error)
          ? `Balance not confirmed.${rejectionReason(error)}`
          : "Couldn’t confirm the balance was recorded. Try again; it won’t be recorded twice.",
        { id },
      );
    } finally {
      setPending(false);
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    }
  }

  return (
    <FinanceScreen title="Starting balance">
      <Stack.Screen options={{ title: "starting balance" }} />
      <ReadState query={sources}>
        {!account ? (
          <Copy secondary>This account is unavailable.</Copy>
        ) : (
          <>
            <Copy secondary>
              {`Enter what ${account.name} shows right now, and say which recent movements that figure already includes. It is your statement, not a bank check.`}
            </Copy>
            <Segments value={kind} options={["Current", "Available"]} onChange={setKind} />
            <Group>
              <TextRow
                label="Balance"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numbers-and-punctuation"
                placeholder="0.00"
                editable={!pending}
                correction={
                  balance === undefined ? "Enter an exact amount, such as 1250.40" : undefined
                }
              />
              <TextRow
                label="Keep at least"
                value={floor}
                onChangeText={setFloor}
                keyboardType="decimal-pad"
                placeholder="Optional"
                editable={!pending}
                correction={
                  floorValue === undefined || (floorValue !== null && floorValue < 0)
                    ? "Enter an amount of zero or more, or leave it blank"
                    : undefined
                }
              />
            </Group>
            <Copy secondary>Leaving the floor blank means unknown, not zero.</Copy>
            <Heading title="Trust it for" />
            <Segments
              value={valid}
              options={Object.keys(validity) as (keyof typeof validity)[]}
              onChange={setValid}
            />
            {!complete && (
              <Copy secondary>
                This account’s history isn’t fully loaded, so the balance can’t be confirmed yet.
              </Copy>
            )}
            {movements.length > 0 && (
              <>
                <Heading title="Already in this balance?" />
                <Card rows>
                  {movements.map((item) => (
                    <FinanceRow
                      key={item.id}
                      title={item.merchant}
                      subtitle={`${formatLocalDate(item.date)}${item.pending ? " · Pending" : ""} · ${
                        reflections[item.id] === "included"
                          ? "Included"
                          : reflections[item.id] === "not_included"
                            ? "Not included"
                            : "Tap to answer"
                      }`}
                      value={formatMoney(
                        dollars(
                          item.direction === "expense" ? -item.amountCents : item.amountCents,
                        ),
                        item.currencyCode,
                      )}
                      valueTone={reflections[item.id] ? undefined : "attention"}
                      onPress={
                        pending
                          ? undefined
                          : () =>
                              setReflections((current) => ({
                                ...current,
                                [item.id]:
                                  current[item.id] === "included" ? "not_included" : "included",
                              }))
                      }
                    />
                  ))}
                </Card>
              </>
            )}
            <Actions inset={false}>
              <Action
                label="Confirm balance"
                disabled={!ready || pending}
                onPress={() => void save()}
              />
            </Actions>
          </>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
