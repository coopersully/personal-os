import {
  financeAccountStructures,
  financeGlanceDayWords,
  financeMonthName,
} from "@personal-os/domain";
import { router } from "expo-router";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { summaryArtHeight } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { onSky, type SummaryWords, usePictureSummary } from "../../components/picture-summary";
import { Placeholder } from "../../components/placeholder";
import { formatClock } from "../calendar/logic";
import { useShownTimeZone } from "../calendar/shown-zone";
import { progressAction } from "../progress/data";
import { balancesFor, balanceTotal } from "./balances";
import { cashflowPage } from "./cashflow-data";
import { useFinance, useFinanceRead, useUpcoming } from "./data";
import { droppedAccounts } from "./dropped-account";
import { wholeMoney as wholeDollars } from "./money-pictures";
import { UsualMonthCard } from "./months-card";
import { openMonths, useFinanceMonths, useMonthFinished } from "./months-data";
import { ownedBalance } from "./net-worth";
import { OverviewDecisions } from "./overview-decisions";
import { FogPicture, fogHeight, RunwayPicture } from "./overview-picture";
import { PaydayCorrection, PaydayRow, usePayday } from "./payday";
import { upcomingScope } from "./presentation";
import { useRecurringHold } from "./recurring-item";
import {
  buildRunway,
  incomeBeforePayday,
  overviewWords,
  runwayBills,
  runwayHeight,
  runwayShape,
  runwayWords,
  wholeMoney,
} from "./runway";
import { FinishFinanceSetup } from "./setup";
import { IconTile, moneyTone, NamedTile, SheetRow, SheetRows, SheetSection } from "./sheet";
import { financeReads, ReadState, useFinancePageRefresh } from "./ui";
import { useUpcomingCategories } from "./upcoming-category";

const openCashFlow = () =>
  router.navigate({ pathname: "/finances/plan", params: { view: "Cash flow" } });

/** The verdict and the bills behind it, as the drawing at the top of Overview. */
function useOverviewPicture(cash: string | null) {
  const { timezone } = useFinance();
  const clockZone = useShownTimeZone();
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const payday = usePayday().data;
  const timeZone = glance.data?.timeZone ?? timezone ?? "UTC";
  const scope = upcomingScope(timeZone);
  const today = scope.from;
  const left = glance.data?.leftToSpend;
  const until = left?.untilDate ?? today;
  const near = useUpcoming();
  // Upcoming covers 30 days. A payday further out needs the bills up to it.
  const range = { from: today, to: until };
  const beyond = until > scope.to;
  const far = useFinanceRead(
    ["upcoming", range],
    (api) => api.listFinanceRecurringOccurrences(range),
    beyond,
  );
  const upcoming = beyond ? far : near;
  const undated = !!upcoming.data?.unavailableSources.some(
    ({ source }) => source.kind === "obligation",
  );
  const obligations = useUpcomingCategories(undated);
  const income = useFinanceRead(
    ["income-streams"],
    (api) => api.listFinanceIncomeStreams(),
    !!upcoming.data?.unavailableSources.some(({ source }) => source.kind === "income"),
  );
  // A payday that has passed belongs to an old answer; the next read replaces it.
  if (!glance.data || (left && until <= today))
    return {
      glance,
      words: null,
      picture: {
        palette: glance.isError ? picturePalette.fog : picturePalette.checking,
        title: "Overview",
        detail: glance.isError ? "Can’t check your money right now." : undefined,
        art: glance.isError && <FogPicture known={false} />,
        artHeight: summaryArtHeight,
      },
    };
  const deposit = upcoming.data && incomeBeforePayday(upcoming.data, income.data, { today, until });
  const bills =
    upcoming.data && deposit === false && !(undated && obligations.isPending)
      ? runwayBills(upcoming.data, obligations.data, { today, until })
      : null;
  const { tone, title, detail } = overviewWords(glance.data, {
    today,
    cash,
    payday,
    placed: bills,
  });
  if (tone === "fog" || !left)
    return {
      glance,
      // What nohmi needs to know is asked below, so nothing covers it.
      words: null,
      picture: {
        title: "Overview",
        detail: onSky(title, detail),
        palette: picturePalette.fog,
        art: <FogPicture known={!!cash} />,
        artHeight: fogHeight,
      },
    };
  const currency = glance.data.currencyCode;
  const runway =
    bills && buildRunway({ leftCents: left.amountCents, currency, today, until, bills });
  return {
    glance,
    words: {
      // Once a day, and again when the verdict or the payday behind it changes.
      id: `${today}:${tone}:${until}`,
      title,
      line:
        !bills && upcoming.isError
          ? `${detail} The bills on the way can’t be shown right now.`
          : detail,
      time: formatClock(glance.data.computedAt, clockZone),
      action: { label: "See bills", onPress: openCashFlow },
    } satisfies SummaryWords,
    picture: {
      title: "Overview",
      palette: picturePalette[tone],
      art: runway && <RunwayPicture shape={runwayShape(runway)} tight={tone === "tight"} />,
      // No hill is coming, so the sky closes up.
      artHeight: deposit || income.isError || upcoming.isError ? 60 : runwayHeight,
      artLabel:
        runway && bills ? runwayWords(runway, bills, { today, until, currency }) : undefined,
    },
  };
}

const dueWords = (date: string, today: string) => {
  const words = financeGlanceDayWords(date, today);
  // A date is written out in a row, where there is room for it.
  const row = /\d/.test(words)
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      })
    : words;
  return `${row.charAt(0).toUpperCase()}${row.slice(1)}`;
};

/** The next bills and paycheck. "See all" has the whole month. */
function Next({ today, tight }: { today: string; tight: boolean }) {
  const upcoming = useUpcoming();
  const payday = usePayday();
  const hold = useRecurringHold();
  const waiting = (upcoming.data?.occurrences ?? [])
    .filter(
      (item) =>
        item.inCurrentSchedule &&
        (item.matchState === "expected" || item.matchState === "partially_matched"),
    )
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
  const pay = waiting.find((item) => item.source.kind === "income");
  // The next bills, and the paycheck even when more bills come first.
  const rows = [
    ...waiting.filter((item) => item !== pay).slice(0, pay ? 2 : 3),
    ...(pay ? [pay] : []),
  ].sort((a, b) => a.localDate.localeCompare(b.localDate));
  if (upcoming.data && !rows.length) return null;
  return (
    <SheetSection
      title="Next"
      action={
        tight
          ? undefined
          : {
              label: "See all",
              accessibilityLabel: "See upcoming income and bills",
              onPress: openCashFlow,
            }
      }
    >
      {/* The payday row goes above these, so they wait for it instead of being pushed down. */}
      <ReadState
        query={{
          ...upcoming,
          isPending: upcoming.isPending || (payday.isPending && !upcoming.isError),
        }}
      >
        <SheetRows>
          {rows.map((item) => {
            const income = item.source.kind === "income";
            return (
              <SheetRow
                key={item.key}
                title={item.displayName}
                detail={dueWords(item.localDate, today)}
                value={
                  item.remainingExpectedCents == null
                    ? "Amount unknown"
                    : `${income ? "+" : ""}${wholeMoney(item.remainingExpectedCents, item.currencyCode)}`
                }
                income={income}
                leading={
                  income ? (
                    <IconTile icon="wallet" tone={moneyTone.green} />
                  ) : (
                    <NamedTile name={item.displayName} fallback="receipt" />
                  )
                }
                onPress={() => cashflowPage("item", { kind: item.source.kind, id: item.source.id })}
                hold={hold(item.source.kind, item.source.id)}
              />
            );
          })}
        </SheetRows>
      </ReadState>
    </SheetSection>
  );
}

/** What could close the gap: subscriptions that renew before payday, and money kept elsewhere. */
function WhatWouldHelp({ today, until, short }: { today: string; until: string; short: number }) {
  const obligations = useUpcomingCategories(true);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const pausable = (obligations.data ?? [])
    .filter(
      (item) =>
        item.kind === "subscription" &&
        item.status === "active" &&
        !!item.nextExpectedDate &&
        item.nextExpectedDate >= today &&
        item.nextExpectedDate < until,
    )
    .sort((a, b) => b.expectedAmount - a.expectedAmount)
    .slice(0, 2);
  const need = Math.ceil(short / 100);
  const roles = financeAccountStructures(accounts.data?.accounts ?? []);
  const [spare] = (accounts.data?.accounts ?? [])
    .filter(
      (account) =>
        account.kind === "cash" &&
        account.includeInPlanning &&
        account.currencyCode === "USD" &&
        account.status !== "needs_reauth" &&
        ["savings", "vault"].includes(roles.get(account.id)?.role ?? "") &&
        (ownedBalance(account) ?? 0) >= need,
    )
    .sort((a, b) => (ownedBalance(b) ?? 0) - (ownedBalance(a) ?? 0));
  if (!pausable.length && !spare) return null;
  return (
    <SheetSection title="What would help">
      <SheetRows>
        {pausable.map((item) => (
          <SheetRow
            key={item.id}
            title={`Pause ${item.displayName}`}
            detail={`Renews ${dueWords(item.nextExpectedDate ?? today, today).replace(/^T(?=o)/, "t")}`}
            value={wholeDollars(item.expectedAmount)}
            leading={<NamedTile name={item.displayName} fallback="categoryEntertainment" />}
            onPress={() => cashflowPage("item", { kind: "obligation", id: item.id })}
          />
        ))}
        {spare && (
          <SheetRow
            title={`Move ${wholeDollars(need)} from ${spare.name}`}
            detail={`You’d still have ${wholeDollars(Math.floor((ownedBalance(spare) ?? 0) - need))}. Move it at your bank.`}
            leading={<IconTile icon="refresh" tone={moneyTone.green} />}
            onPress={() => router.push({ pathname: "/finance-account", params: { id: spare.id } })}
          />
        )}
      </SheetRows>
    </SheetSection>
  );
}

/** Overview on iPhone: the verdict and the hill, one question at a time, then what comes next. */
export function OverviewPicturePage() {
  useFinancePageRefresh("Overview");
  const { timezone } = useFinance();
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const balances = accounts.data && balancesFor(accounts.data);
  const total = accounts.data && balances && balanceTotal(balances.cash, accounts.data.accounts);
  const cash =
    total?.amount == null
      ? null
      : // "Without Savings" reads on from the amount.
        `${wholeDollars(total.amount, balances?.cash.currency)} in cash now${
          total.note ? `, ${total.note.replace(/^W/, "w")}` : ""
        }`;
  const { glance, words, picture } = useOverviewPicture(cash);
  const [dropped] = droppedAccounts(accounts.data?.accounts);
  const payday = usePayday().data;
  const suggested = payday?.suggestedPaycheck;
  const months = useFinanceMonths();
  const finished = useMonthFinished();
  const { problems } = useConnectionProblems("finances");
  const summary = usePictureSummary({
    workspace: "finances",
    // The answer rests on the paycheck and on every account, so a question about those goes first,
    // and so does a bank that stopped sending.
    words:
      suggested || payday?.changedPaycheck || dropped || problems.length
        ? null
        : words && finished
          ? {
              id: `month:${finished.month}`,
              title: finished.title,
              line: finished.line,
              time: words.time,
              onDismiss: finished.seen,
              action: {
                label: `See ${financeMonthName(finished.month)}`,
                onPress: () => {
                  finished.seen();
                  openMonths({ month: finished.month });
                },
              },
            }
          : words,
    menu: [
      { id: "months", label: "Months", icon: "calendar", onPress: () => openMonths() },
      progressAction("finances"),
      {
        id: "bills",
        label: "Bills & subscriptions",
        short: "Bills",
        icon: "receipt",
        onPress: () => cashflowPage("bills"),
      },
      {
        id: "income",
        label: "Income",
        short: "Income",
        icon: "wallet",
        onPress: () => cashflowPage("income"),
      },
      {
        id: "activity",
        label: "What changed",
        icon: "history",
        onPress: () =>
          router.navigate({ pathname: "/finances/assistant", params: { view: "Activity" } }),
      },
      {
        id: "reviews",
        label: "Reviews and approvals",
        icon: "check",
        onPress: () =>
          router.navigate({ pathname: "/finances/assistant", params: { view: "For you" } }),
      },
    ],
  });
  const today = upcomingScope(glance.data?.timeZone ?? timezone ?? "UTC").from;
  const left = glance.data?.leftToSpend;
  const tight = glance.data?.state === "heads_up" && !!left && left.untilDate > today;
  return (
    <PictureScreen
      picture={
        words && !summary.words ? { ...picture, detail: onSky(words.title, words.line) } : picture
      }
      summary={summary}
      refreshScope={financeReads}
    >
      <ConnectionAlert workspace="finances" />
      {glance.isError && <ReadState query={glance}>{null}</ReadState>}
      <FinishFinanceSetup />
      {tight && <WhatWouldHelp today={today} until={left.untilDate} short={-left.amountCents} />}
      <OverviewDecisions />
      {suggested?.landsInSavings && suggested.accountName && (
        <SheetRows>
          <SheetRow
            title={`It lands in ${suggested.accountName}`}
            detail="That counts too. Any cash account works."
            leading={<IconTile icon="wallet" tone={moneyTone.green} />}
          />
        </SheetRows>
      )}
      <PaydayCorrection />
      <PaydayRow />
      <UsualMonthCard view={months.data} />
      <Next today={today} tight={tight} />
      {/* The verdict lands on the sky or over the page, so nothing may move when this goes. */}
      {!words && !picture.detail && <Placeholder label="Checking your money" shape="card" />}
    </PictureScreen>
  );
}
