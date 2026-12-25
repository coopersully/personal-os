import { financeAccountStructures, financeGlanceDayWords } from "@personal-os/domain";
import { router } from "expo-router";
import { useWorkspaceHeader } from "../../components/header-page";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { InboxStack } from "../decisions/inbox-stack";
import { balancesFor, balanceTotal } from "./balances";
import { cashflowPage } from "./cashflow-data";
import { useFinance, useFinanceRead, useUpcoming } from "./data";
import { DroppedAccountQuestion, droppedAccounts } from "./dropped-account";
import { wholeMoney as wholeDollars } from "./money-pictures";
import { ownedBalance } from "./net-worth";
import { FogPicture, fogHeight, RunwayPicture } from "./overview-picture";
import { PaycheckQuestion, PaydayRow, usePayday } from "./payday";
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

/** The verdict and the bills behind it, as the drawing at the top of Overview. */
function useOverviewPicture(cash: string | null) {
  const { timezone } = useFinance();
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const payday = usePayday().data;
  const scope = upcomingScope(glance.data?.timeZone ?? timezone ?? "UTC");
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
      picture: {
        palette: glance.isError ? picturePalette.fog : picturePalette.checking,
        waiting: !glance.isError,
        titleSize: glance.isError ? undefined : ("small" as const),
        title: glance.isError ? "Can’t check your money right now" : "Checking your money",
        art: glance.isError && <FogPicture known={false} />,
        artHeight: fogHeight,
      },
    };
  const deposit = upcoming.data && incomeBeforePayday(upcoming.data, income.data, { today, until });
  const bills =
    upcoming.data && deposit === false && !(undated && obligations.isPending)
      ? runwayBills(upcoming.data, obligations.data, { today, until })
      : null;
  const { tone, ...words } = overviewWords(glance.data, { today, cash, payday, placed: bills });
  if (tone === "fog" || !left)
    return {
      glance,
      picture: {
        ...words,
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
    picture: {
      ...words,
      detail:
        !bills && upcoming.isError
          ? [words.detail, "The bills on the way can’t be shown right now."]
              .filter(Boolean)
              .join(" ")
          : words.detail,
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
  const all = () => router.navigate({ pathname: "/finances/plan", params: { view: "Cash flow" } });
  if (upcoming.data && !rows.length) return null;
  return (
    <SheetSection
      title="Next"
      action={
        tight
          ? undefined
          : { label: "See all", accessibilityLabel: "See upcoming income and bills", onPress: all }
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
  const dropped = droppedAccounts(accounts.data?.accounts);
  const balances = accounts.data && balancesFor(accounts.data);
  const total = accounts.data && balances && balanceTotal(balances.cash, accounts.data.accounts);
  const cash =
    total?.amount == null
      ? null
      : // "Without Savings" reads on from the amount.
        `${wholeDollars(total.amount, balances?.cash.currency)} in cash now${
          total.note ? `, ${total.note.replace(/^W/, "w")}` : ""
        }`;
  const { glance, picture } = useOverviewPicture(cash);
  const suggested = usePayday().data?.suggestedPaycheck;
  useWorkspaceHeader({
    menu: [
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
    <PictureScreen picture={picture} refreshScope={financeReads}>
      {glance.isError && <ReadState query={glance}>{null}</ReadState>}
      <FinishFinanceSetup />
      {tight && <WhatWouldHelp today={today} until={left.untilDate} short={-left.amountCents} />}
      <PaycheckQuestion />
      {suggested?.landsInSavings && suggested.accountName && (
        <SheetRows>
          <SheetRow
            title={`It lands in ${suggested.accountName}`}
            detail="That counts too. Any cash account works."
            leading={<IconTile icon="wallet" tone={moneyTone.green} />}
          />
        </SheetRows>
      )}
      {/* The paycheck decides everything above, so the other questions wait for that answer. */}
      {!suggested &&
        (dropped[0] ? (
          <DroppedAccountQuestion
            key={dropped[0].id}
            account={dropped[0]}
            waiting={dropped.length}
          />
        ) : (
          !!glance.data?.openQuestions && <InboxStack workspaces={["finances"]} />
        ))}
      <PaydayRow />
      <Next today={today} tight={tight} />
    </PictureScreen>
  );
}
