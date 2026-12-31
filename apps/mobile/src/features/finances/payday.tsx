import { undoPaydayDecision } from "@personal-os/api-client/decisions";
import type { FinancePayday, FinancePaydayHold } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { Action } from "../../components/forms/form-rows";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { hasPictures } from "../../components/picture-screen";
import { inOwnApp } from "../../navigation/app-words";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  decideOwn,
  type OwnDecision,
} from "../decisions/decision-stack";
import {
  changedPaycheckCards,
  decideChangedPaycheckCard,
  decidePaycheckCard,
  decidePaydayCard,
  type PaydayCard,
  paycheckCards,
  paydayCards,
  paydayMoney,
  wholeDollars,
} from "../decisions/payday-cards";
import { ordinal } from "../settings/agent-cadence";
import { useFinance, useFinanceRead } from "./data";
import { FogPicture, fogHeight } from "./overview-picture";
import { SunrisePicture, sunriseHeight } from "./payday-picture";
import { formatLocalDate } from "./presentation";
import { IconTile, moneyTone, Pill, SheetRow, SheetRows } from "./sheet";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

export const usePayday = () => useFinanceRead(["payday"], (api) => api.getFinancePayday());

export const count = (total: number, one: string) => `${total} ${one}${total === 1 ? "" : "s"}`;

/** The next payday, or what to say once its day has come and the money has not. */
export const paydayWords = (data: Pick<FinancePayday, "asOf">, nextPayday: string) =>
  nextPayday > data.asOf ? formatLocalDate(nextPayday) : "your paycheck arrives";

const waitingWords = (data: FinancePayday, nextPayday: string) => {
  if (nextPayday <= data.asOf)
    return "It’s due but hasn’t shown up yet. nohmi doesn’t count it until it does.";
  const next = formatLocalDate(nextPayday);
  return data.payLandsInSavings
    ? `Your next paycheck is due ${next}. It lands in savings, so nohmi doesn’t count it as money to spend. Move some to checking to cover bills after that day.`
    : `Your next paycheck is due ${next}. Once it arrives, nohmi asks which goals should get some of it.`;
};
const unavailableWords = `nohmi can’t tell what’s left until payday yet. Check your accounts, pay and bills${inOwnApp("finances", "", " in Finances")}.`;

/** The top of the payday page on iPhone: the sun comes up when the paycheck has really arrived. */
export function paydayPicture(data: FinancePayday | undefined, failed: boolean): PictureProps {
  const fog = {
    palette: picturePalette.fog,
    art: <FogPicture known={false} />,
    artHeight: fogHeight,
  };
  if (!data)
    return {
      ...fog,
      ...(!failed && { palette: picturePalette.checking, art: null, waiting: true }),
      title: failed ? "Can’t check your payday right now" : "Checking your payday",
    };
  const { paycheck, nextPayday, asOf } = data;
  if (paycheck) {
    const today = paycheck.receivedDate === asOf;
    return {
      palette: picturePalette.payday,
      title: today ? "It’s payday" : "Your paycheck arrived",
      figure: wholeDollars(paycheck.amountCents),
      detail: `Landed${paycheck.accountName ? ` in ${paycheck.accountName}` : ""}${
        today ? " today" : ` on ${formatLocalDate(paycheck.receivedDate)}`
      }`,
      art: <SunrisePicture arrived />,
      artHeight: sunriseHeight,
    };
  }
  if (data.state === "waiting" && nextPayday) {
    const days = Math.round((Date.parse(nextPayday) - Date.parse(asOf)) / 86_400_000);
    return {
      palette: picturePalette.payday,
      title:
        days > 1
          ? `Payday is in ${days} days`
          : days === 1
            ? "Payday is tomorrow"
            : "Waiting for your paycheck",
      detail: waitingWords(data, nextPayday),
      art: <SunrisePicture arrived={false} />,
      artHeight: sunriseHeight,
    };
  }
  return { ...fog, title: "Can’t tell yet", detail: unavailableWords };
}

export const nothingToAsk = (data: FinancePayday) =>
  data.settled.length
    ? "That’s everything for this paycheck."
    : "No goal needs part of this paycheck. Give a goal a monthly amount in your budget, or a deadline, to be asked.";
export const holdingWords =
  "Your money hasn’t moved. Move it at your bank, then mark it here once your balance shows it. Each hold ends by itself on payday.";

export const skippedGoals = (data: FinancePayday) =>
  data.settled.filter((row) => row.status === "declined");

/**
 * Overview's way in. Questions come first; after that it stays only while a hold can be ended or a
 * skipped goal asked again, so a quiet day stays quiet.
 */
export function PaydayRow() {
  const { data } = usePayday();
  const row = data && paydayRow(data);
  if (!row) return null;
  if (hasPictures)
    return (
      <SheetRows>
        <SheetRow
          title={row.title}
          detail={row.detail}
          value={row.cents ? wholeDollars(row.cents) : undefined}
          leading={<IconTile icon="wallet" tone={moneyTone.green} />}
          onPress={() =>
            router.navigate({ pathname: "/finances/plan", params: { view: "Payday" } })
          }
        />
      </SheetRows>
    );
  return (
    <Card rows>
      <FinanceRow
        title={row.title}
        subtitle={row.detail}
        value={row.cents ? paydayMoney(row.cents) : undefined}
        icon="finances"
        onPress={() => router.navigate("/finances/payday")}
      />
    </Card>
  );
}
function paydayRow(data: FinancePayday) {
  const held = data.holds.reduce((sum, row) => sum + row.amountCents, 0);
  const skipped = skippedGoals(data).length;
  if (!held && !skipped) return null;
  return {
    title: "Payday",
    detail: held
      ? `Holding for ${count(data.holds.length, "goal")}`
      : `${count(skipped, "goal")} skipped`,
    cents: held,
  };
}

/**
 * "Is this your paycheck?", asked once while nohmi has no current pay to work from, and "Is this
 * your new pay?" when a confirmed employer pays another amount.
 */
export function usePaycheckDecisions(): OwnDecision[] {
  const { api, owner, currentSession: current } = useFinance();
  const client = useQueryClient();
  const { data } = usePayday();
  const refresh = () =>
    Promise.all(
      [["finances", owner], ["decisions", owner], ["today"]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  return [
    ...paycheckCards(owner, data).map((card) => ({
      ...card,
      decide: (side: DecisionSide) => decidePaycheckCard(card, side, { api, current, refresh }),
    })),
    ...changedPaycheckCards(owner, data).map((card) => ({
      ...card,
      decide: (side: DecisionSide) =>
        decideChangedPaycheckCard(card, side, { api, current, refresh }),
    })),
  ];
}

/** What the paycheck that arrived could go toward, for Today. */
export function usePaydayGoals(enabled: boolean): OwnDecision[] {
  const { api, owner, currentSession: current } = useFinance();
  const client = useQueryClient();
  const { data } = useFinanceRead(["payday"], (api) => api.getFinancePayday(), enabled);
  if (!enabled) return [];
  const refresh = () =>
    Promise.all(
      [["finances", owner], ["decisions", owner], ["today"]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  return paydayCards(owner, data).map((card) => ({
    ...card,
    decide: (side) => decidePaydayCard(card, side, { api, current, refresh }),
  }));
}

/** Without this read Finances can't ask about pay, so it says so instead of looking finished. */
export function PaydayUnread() {
  const query = usePayday();
  return query.isError && !query.data ? <ReadState query={query}>{null}</ReadState> : null;
}

/** Everything a payday asks, in one stack: the pay itself, then each goal that could use some. */
export function PaydayDecisions({
  data,
  decide,
}: {
  data: FinancePayday;
  decide: (card: PaydayCard, side: DecisionSide) => Promise<DecisionResult>;
}) {
  const { owner, currentSession } = useFinance();
  const decisions = [
    ...usePaycheckDecisions(),
    ...paydayCards(owner, data).map((card) => ({
      ...card,
      decide: (side: DecisionSide) => decide(card, side),
    })),
  ];
  return <DecisionStack decisions={decisions} current={currentSession} decide={decideOwn} />;
}

/** The answers a payday page can save. Each ends in one toast, with Undo where the server has it. */
export function usePaydayChanges() {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const query = usePayday();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Undo outlives this screen, but never the signed-in person.
  const current = currentSession;
  const refresh = () =>
    Promise.all(
      [["finances", owner], ["decisions", owner], ["today"]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  async function change(
    pending: string,
    done: string,
    work: () => Promise<FinancePayday>,
    undo?: { id: string; revision: number },
  ) {
    if (busy) return;
    setBusy(true);
    const id = actionToast(pending).loading();
    try {
      await work();
      if (!current()) return void dismissToast(id);
      if (undo)
        confirmWithUndo(
          done,
          { id },
          {
            current,
            revert: async () => {
              const outcome = await undoPaydayDecision(api, { ...undo, to: "held" });
              await refresh();
              return outcome;
            },
          },
        );
      else actionToast(done).success({ id });
    } catch {
      if (!current()) return void dismissToast(id);
      actionToast("Couldn’t update payday").error({
        id,
        description: "Check the latest amounts and try again.",
      });
    } finally {
      if (mounted.current) setBusy(false);
      if (current()) await refresh();
    }
  }
  const moved = (hold: FinancePaydayHold) =>
    change(
      "Saving…",
      `${paydayMoney(hold.amountCents)} for ${hold.goalName} is moved`,
      () => api.markFinancePaydayMoved({ id: hold.id, expectedRevision: hold.revision }),
      { id: hold.id, revision: hold.revision + 1 },
    );
  const askAgain = (choice: { id: string; revision: number }, done: string) =>
    change("Saving…", done, () =>
      api.undoFinancePaydayAnswer({ id: choice.id, expectedRevision: choice.revision }),
    );

  const decide = (card: PaydayCard, side: DecisionSide) =>
    decidePaydayCard(card, side, { api, current, refresh });
  const undoCorrection = ({ incomeStreamId, revision }: Correction) =>
    change("Undoing…", "Your payday is back as it was", () =>
      api.undoFinancePaydayCorrection({ id: incomeStreamId, expectedRevision: revision }),
    );
  return { query, owner, busy, moved, askAgain, undoCorrection, decide };
}

type Correction = NonNullable<FinancePayday["correctedPayday"]>;
const often = {
  weekly: "every week",
  biweekly: "every two weeks",
  semimonthly: "twice a month",
  monthly: "once a month",
};

/** What nohmi changed about payday by itself, and the days it read that from. */
export function correctionWords(row: Correction) {
  const days = row.calendarDays?.length
    ? `the ${row.calendarDays.map(ordinal).join(" and ")}`
    : new Date(`${row.nextDate}T12:00:00Z`).toLocaleDateString("en-US", {
        weekday: "long",
        timeZone: "UTC",
      });
  return {
    title:
      row.cadence === row.previousCadence
        ? `Your payday moved to ${days}`
        : `Your payday changed to ${often[row.cadence]}`,
    detail: `Your pay arrives around ${days}. Next is ${formatLocalDate(row.nextDate)}.`,
  };
}

/** Said until the next paycheck, because nohmi changed it while nobody was looking. */
export function PaydayCorrection() {
  const { query, busy, undoCorrection } = usePaydayChanges();
  const row = query.data?.correctedPayday;
  if (!row) return null;
  const { title, detail } = correctionWords(row);
  const undo = {
    label: "Undo",
    accessibilityLabel: "Undo the payday change",
    disabled: busy,
    onPress: () => void undoCorrection(row),
  };
  if (hasPictures)
    return (
      <SheetRows>
        <View>
          <SheetRow
            title={title}
            detail={detail}
            leading={<IconTile icon="calendar" tone={moneyTone.green} />}
          />
          <View style={{ flexDirection: "row", paddingHorizontal: 16, paddingBottom: 12 }}>
            <Pill {...undo} />
          </View>
        </View>
      </SheetRows>
    );
  return (
    <Card rows>
      <FinanceRow title={title} subtitle={detail} icon="calendar" />
      <Action {...undo} />
    </Card>
  );
}

/**
 * Payday by hand: what arrived, one hold question per goal, and what is left until the next
 * payday. Holding lowers Safe to spend and nothing else; the person moves the money themselves.
 */
export function FinancePaydayScreen() {
  const { query, busy, moved, askAgain, decide } = usePaydayChanges();
  const data = query.data;
  const next = data?.nextPayday ? paydayWords(data, data.nextPayday) : null;
  const skipped = data ? skippedGoals(data) : [];
  return (
    <FinanceScreen title="Payday">
      <ReadState query={query}>
        {data && (
          <>
            {data.paycheck ? (
              <Card rows>
                <FinanceRow
                  title={data.paycheck.name}
                  subtitle={`${data.paycheck.accountName} · ${formatLocalDate(data.paycheck.receivedDate)}`}
                  value={paydayMoney(data.paycheck.amountCents)}
                  icon="finances"
                />
                {data.billsBeforePaydayCents !== null && next && (
                  <FinanceRow
                    title={`Bills before ${next}`}
                    subtitle={count(data.billsBeforePaydayCount ?? 0, "bill")}
                    value={paydayMoney(data.billsBeforePaydayCents)}
                    icon="calendar"
                  />
                )}
                {data.safeToSpendCents !== null && next && (
                  <FinanceRow
                    title={
                      data.safeToSpendCents < 0 ? `Short before ${next}` : `Left until ${next}`
                    }
                    subtitle={
                      data.heldCents
                        ? `After bills and ${paydayMoney(data.heldCents)} you’re holding`
                        : "After bills"
                    }
                    value={paydayMoney(Math.abs(data.safeToSpendCents))}
                    valueTone={data.safeToSpendCents < 0 ? "attention" : undefined}
                    icon="receipt"
                  />
                )}
              </Card>
            ) : data.state === "waiting" && data.nextPayday ? (
              <Copy>{waitingWords(data, data.nextPayday)}</Copy>
            ) : null}
            {data.state === "unavailable" && <Copy>{unavailableWords}</Copy>}
            <PaydayCorrection />
            <PaydayDecisions data={data} decide={decide} />
            {data.state === "ready" && !data.decisions.length && !data.holds.length && (
              <Copy secondary>{nothingToAsk(data)}</Copy>
            )}
            {data.holds.length > 0 && (
              <Section title="Holding">
                <Copy secondary>{holdingWords}</Copy>
                {data.holds.map((hold) => (
                  <Card rows key={hold.id}>
                    <FinanceRow
                      title={hold.goalName}
                      subtitle={`Until ${formatLocalDate(hold.untilDate)}`}
                      value={paydayMoney(hold.amountCents)}
                      icon="save"
                    />
                    <View>
                      <Action
                        label="I moved it"
                        accessibilityLabel={`I moved the money for ${hold.goalName}`}
                        disabled={busy}
                        onPress={() => void moved(hold)}
                      />
                      <Action
                        label="Stop holding"
                        accessibilityLabel={`Stop holding for ${hold.goalName}`}
                        disabled={busy}
                        onPress={() =>
                          void askAgain(hold, `No longer holding for ${hold.goalName}`)
                        }
                      />
                    </View>
                  </Card>
                ))}
              </Section>
            )}
            {skipped.length > 0 && (
              <Section title="Skipped">
                <Card rows>
                  {skipped.map((row) => (
                    <FinanceRow
                      key={row.id}
                      title={row.goalName}
                      subtitle="Ask again"
                      value={paydayMoney(row.amountCents)}
                      icon="history"
                      onPress={() =>
                        void askAgain(row, `${row.goalName} is back in your questions`)
                      }
                    />
                  ))}
                </Card>
              </Section>
            )}
          </>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
