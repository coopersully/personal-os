import {
  answerChangedPaycheck,
  answerPaycheckQuestion,
  answerPaydayDecision,
  type DecisionUndoOutcome,
  undoPaydayDecision,
} from "@personal-os/api-client/decisions";
import type { FinancePayday, FinancePaydayDecision } from "@personal-os/domain";
import { router } from "expo-router";
import { Text, View } from "react-native";
import { tabular, useTheme } from "../../theme";
import type { useFinance } from "../finances/data";
import { formatLocalDate, formatMoney } from "../finances/presentation";
import type { DecisionResult, DecisionSide, StackDecision } from "./decision-stack";

type Api = ReturnType<typeof useFinance>["api"];
export type PaydayCard = StackDecision & { payday: FinancePaydayDecision };

/** Whole dollars when there are no cents to lose. */
export const wholeDollars = (cents: number) => paydayMoney(cents).replace(/\.00$/, "");
export const paydayMoney = (cents: number) => formatMoney(cents / 100, "USD");

/** What a day has left once this much is set aside, or nothing when there is no useful amount. */
function afterwards(data: FinancePayday, cents: number) {
  if (data.safeToSpendCents === null || !data.nextPayday) return null;
  const days = Math.round((Date.parse(data.nextPayday) - Date.parse(data.asOf)) / 86_400_000);
  const each = Math.floor((data.safeToSpendCents - cents) / Math.max(1, days) / 100);
  return days > 1 && each > 0
    ? `You’d still have ${paydayMoney(each * 100).slice(0, -3)} a day.`
    : null;
}

/** One card per goal that could use part of the paycheck that arrived. */
export function paydayCards(owner: string | undefined, data: FinancePayday | undefined) {
  const paycheck = data?.paycheck;
  if (!paycheck) return [];
  return data.decisions.map(
    (payday): PaydayCard => ({
      key: JSON.stringify([owner, "payday", payday.id, payday.revision, payday.amountCents]),
      workspace: "finances",
      helper: "Payday",
      question: `Put ${wholeDollars(payday.amountCents)} toward ${payday.goalName}?`,
      detail: [payday.reason, afterwards(data, payday.amountCents)].filter(Boolean).join(" "),
      // A yes only holds the amount, so the card never sounds like a transfer.
      reason: "nohmi sets it aside. You move it at your bank.",
      yesLabel: "Yes",
      noLabel: "Not now",
      payday,
    }),
  );
}

/** Answers one card and offers the server's own inverse. A hold moves no money. */
export async function decidePaydayCard(
  { payday }: Pick<PaydayCard, "payday">,
  side: DecisionSide,
  { api, current, refresh }: { api: Api; current: () => boolean; refresh: () => Promise<unknown> },
): Promise<DecisionResult> {
  const outcome = await answerPaydayDecision(api, payday, side === "yes" ? "accept" : "decline");
  if (!current()) return { outcome: "abandoned" };
  await refresh();
  if (!current()) return { outcome: "abandoned" };
  if (outcome !== "applied") return { outcome };
  return {
    outcome,
    title:
      side === "yes"
        ? `Holding ${paydayMoney(payday.amountCents)} for ${payday.goalName}`
        : `Nothing held for ${payday.goalName}`,
    undo: async (): Promise<DecisionUndoOutcome> => {
      if (!current()) return "refused";
      const undone = await undoPaydayDecision(api, {
        id: payday.id,
        revision: payday.revision + 1,
        to: "open",
      });
      if (current()) await refresh();
      return undone;
    },
  };
}

type SuggestedPaycheck = NonNullable<FinancePayday["suggestedPaycheck"]>;
export type PaycheckCard = StackDecision & { suggested: SuggestedPaycheck };

const weekday = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

/** How often it comes, naming the weekday when it always falls on one. */
function rhythm({ cadence, nextDate }: SuggestedPaycheck) {
  if (cadence === "weekly") return `every ${weekday(nextDate)}`;
  if (cadence === "biweekly") return `every other ${weekday(nextDate)}`;
  return { semimonthly: "twice a month", monthly: "every month", irregular: "now and then" }[
    cadence
  ];
}

/** The deposits that make it look like pay, side by side. */
function Deposits({ rows }: { rows: NonNullable<SuggestedPaycheck["recentDeposits"]> }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {rows.map((row) => (
        <View
          key={row.date}
          style={{
            flexGrow: 1,
            flexBasis: 88,
            alignItems: "center",
            borderRadius: 14,
            paddingVertical: 9,
            backgroundColor: t.canvas,
          }}
        >
          <Text style={{ color: t.secondary, fontSize: 13 }}>{formatLocalDate(row.date)}</Text>
          <Text style={{ ...tabular, color: t.ink, fontSize: 16, fontWeight: "600" }}>
            {wholeDollars(row.amountCents)}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The one deposit nohmi needs confirmed before it can work toward a payday. */
export function paycheckCards(
  owner: string | undefined,
  data: FinancePayday | undefined,
): PaycheckCard[] {
  const suggested = data?.suggestedPaycheck;
  if (!suggested) return [];
  const deposits = suggested.recentDeposits;
  return [
    {
      key: JSON.stringify([owner, "paycheck", suggested.incomeStreamId, suggested.revision]),
      workspace: "finances",
      question: "Is this your paycheck?",
      detail: `${suggested.name}, ${rhythm(suggested)}`,
      ...(deposits?.length
        ? { body: <Deposits rows={deposits} /> }
        : {
            reason: `About ${paydayMoney(suggested.amountCents)}, next around ${formatLocalDate(suggested.nextDate)}.`,
          }),
      yesLabel: "Yes, that’s it",
      noLabel: "No",
      onAsk: () => router.navigate("/finances/assistant?view=Conversation"),
      suggested,
    },
  ];
}

export async function decidePaycheckCard(
  { suggested }: Pick<PaycheckCard, "suggested">,
  side: DecisionSide,
  { api, current, refresh }: { api: Api; current: () => boolean; refresh: () => Promise<unknown> },
): Promise<DecisionResult> {
  const outcome = await answerPaycheckQuestion(api, suggested, side === "yes");
  if (!current()) return { outcome: "abandoned" };
  await refresh();
  if (!current()) return { outcome: "abandoned" };
  if (outcome !== "applied") return { outcome };
  return {
    outcome,
    title:
      side === "yes" ? `${suggested.name} is your pay` : `${suggested.name} won’t count as pay`,
  };
}

type ChangedPaycheck = NonNullable<FinancePayday["changedPaycheck"]>;
export type ChangedPaycheckCard = StackDecision & { changed: ChangedPaycheck };

/** A confirmed employer paid another amount. Either answer moves the payday on. */
export function changedPaycheckCards(
  owner: string | undefined,
  data: FinancePayday | undefined,
): ChangedPaycheckCard[] {
  const changed = data?.changedPaycheck;
  if (!changed) return [];
  const paid = wholeDollars(changed.amountCents);
  return [
    {
      key: JSON.stringify([owner, "changed-pay", changed.transactionId, changed.revision]),
      workspace: "finances",
      question: `Is ${paid} your new pay?`,
      detail: `${changed.name} paid ${paid} on ${formatLocalDate(changed.receivedDate)}. It’s usually ${wholeDollars(changed.expectedCents)}.`,
      yesLabel: "Yes, from now on",
      noLabel: "Just this once",
      onAsk: () => router.navigate("/finances/assistant?view=Conversation"),
      changed,
    },
  ];
}

export async function decideChangedPaycheckCard(
  { changed }: Pick<ChangedPaycheckCard, "changed">,
  side: DecisionSide,
  { api, current, refresh }: { api: Api; current: () => boolean; refresh: () => Promise<unknown> },
): Promise<DecisionResult> {
  const outcome = await answerChangedPaycheck(api, changed, side === "yes");
  if (!current()) return { outcome: "abandoned" };
  await refresh();
  if (!current()) return { outcome: "abandoned" };
  if (outcome !== "applied") return { outcome };
  return {
    outcome,
    title:
      side === "yes"
        ? `Your pay is now ${wholeDollars(changed.amountCents)}`
        : `Your usual pay stays ${wholeDollars(changed.expectedCents)}`,
  };
}
