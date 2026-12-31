import { spendingCoverage } from "@personal-os/client-features/finance";
import type {
  FinanceSpendingDashboard,
  FinanceSpendingReferenceFilter,
  FinanceSpendingScope,
} from "@personal-os/domain";
import { daysInRange } from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { IconName } from "../../components/icons";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { useCategoryIcon } from "./category-look";
import { monthName, roomWords, shareWords, shopTotals, wholeMoney } from "./money-pictures";
import { formatLocalDate, formatMoney } from "./presentation";
import {
  IconTile,
  iconTone,
  moneyTone,
  SheetNote,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import type { SpendingPeriod } from "./spending-math";
import {
  BucketTile,
  bucketArtHeight,
  bucketColor,
  SpendingClimb,
  SpendingWater,
  spendingArtHeight,
} from "./spending-picture";
import type { OpenSpendingEvidence } from "./spending-views";

/** The approved budget for exactly the month on screen, once all of its spending is in. */
export function monthBudget(dashboard: FinanceSpendingDashboard) {
  const { scope } = dashboard.snapshot;
  const budget = dashboard.monthlyBudget;
  if (
    budget?.state !== "qualified" ||
    budget.period.from !== scope.from ||
    budget.period.through !== scope.through
  )
    return null;
  return budget;
}
const readyBudget = (dashboard: FinanceSpendingDashboard) => {
  const budget = monthBudget(dashboard);
  return budget?.coverage === "complete" ? budget : null;
};

const counted = (dashboard: FinanceSpendingDashboard) => !spendingCoverage(dashboard).missing;

export const findGroup = (dashboard: FinanceSpendingDashboard, id: string | null) =>
  id === null
    ? undefined
    : dashboard.groups
        .flatMap((group) => [group, ...(group.categories ?? [])])
        .find((group) => group.id === id);

function comparisonWords(
  period: SpendingPeriod,
  compared: { from: string; through: string },
  soFar: boolean,
  /** The period ends today, so the one before it is compared whole. */
  lastDay: boolean,
) {
  const day = formatLocalDate(compared.through);
  if (period === "today") return { title: "all of yesterday", line: "Yesterday" };
  if (period === "custom") {
    const days = daysInRange(compared.from, compared.through);
    const words = days === 1 ? "the day before" : `the ${days} days before`;
    return { title: words, line: words.replace(/^t/, "T") };
  }
  if (soFar && lastDay) return { title: `last ${period}`, line: `Last ${period}` };
  return soFar
    ? { title: `last ${period} by now`, line: `Last ${period} by ${day}` }
    : { title: `the ${period} before`, line: `The ${period} before` };
}

/** What the page says and draws. It only compares amounts that are known to be complete. */
export function spendingPicture({
  dashboard,
  previous,
  earlier = [],
  compared,
  period,
  groupId,
  today,
  state,
}: {
  /** The whole period, so its budget matches and the days still to come are known. */
  dashboard: FinanceSpendingDashboard | undefined;
  previous: FinanceSpendingDashboard | undefined;
  /** The same days of the months before `previous`. Together they make a usual month. */
  earlier?: readonly (FinanceSpendingDashboard | undefined)[];
  compared: Pick<FinanceSpendingScope, "from" | "through"> | undefined;
  period: SpendingPeriod;
  /** The bucket that is open, if one is. */
  groupId: string | null;
  /** The person's own day, which says whether the period is still running. */
  today: string | null;
  /** Why there is no dashboard yet. */
  state: "loading" | "failed" | "timezone" | "dates";
}): PictureProps {
  if (!dashboard)
    return {
      palette: state === "loading" ? picturePalette.checking : picturePalette.fog,
      waiting: state === "loading",
      title: {
        loading: "Adding up your spending",
        failed: "I couldn’t load your spending",
        timezone: "I need your timezone first",
        dates: "I need two dates to add up",
      }[state],
      art: null,
      artHeight: spendingArtHeight,
    };
  const { scope, bins, netCents } = dashboard.snapshot;
  const palette = picturePalette.spending;
  const group = findGroup(dashboard, groupId);
  const budget = readyBudget(dashboard);
  const daysToCome = bins.filter((bin) => bin.future).length;
  const soFar = today !== null && scope.from <= today && today <= scope.through;
  const month = monthName(scope.from);
  const coverage = spendingCoverage(dashboard);
  if (coverage.amountCents === null)
    return {
      palette: picturePalette.fog,
      title: "Spending unavailable",
      detail: coverage.emptyLabel,
      art: null,
      artHeight: spendingArtHeight,
    };
  const complete = coverage.complete;
  const gaps = [
    coverage.missing ? "Some spending is still missing, so this may be low." : null,
    dashboard.source.freshness === "stale" || dashboard.source.freshness === "unavailable"
      ? "Some accounts need an update."
      : null,
  ].filter(Boolean);

  const groupBudget = group && budget?.groups.find((item) => item.groupId === group.id);
  const limit = (group ? groupBudget?.budgetCents : budget?.totals?.budgetCents || null) ?? null;
  const spentCents = group
    ? limit === null
      ? group.netCents
      : (groupBudget?.usedCents ?? group.netCents)
    : limit === null
      ? netCents
      : (budget?.totals?.usedCents ?? netCents);
  const spent = spentCents / 100;
  const shownCents = group ? group.netCents : netCents;
  // Months with no spending at all are from before the accounts were connected.
  const months = [previous, ...earlier].filter(
    (item) => item && counted(item) && item.snapshot.netCents > 0,
  ) as FinanceSpendingDashboard[];
  const usualPace = period === "month" && counted(previous ?? dashboard) && months.length > 1;
  const words =
    compared &&
    (usualPace
      ? {
          title: "your usual pace",
          line: soFar && daysToCome ? `Usual by ${formatLocalDate(today)}` : "A usual month",
        }
      : comparisonWords(period, compared, soFar, !daysToCome));
  const centsIn = (item: FinanceSpendingDashboard) =>
    group ? (findGroup(item, group.id)?.netCents ?? 0) : item.snapshot.netCents;
  // A budget may count other accounts than this page does. Then the two can't share a drawing.
  const usual =
    previous &&
    words &&
    !coverage.missing &&
    counted(previous) &&
    Math.abs(shownCents - spentCents) < 100
      ? (usualPace
          ? months.reduce((sum, item) => sum + centsIn(item), 0) / months.length
          : centsIn(previous)) / 100
      : null;
  const left = limit === null ? null : limit / 100 - spent;
  const used = limit ? spentCents / limit : 0;
  const tight = used > 1 || (used > 0.85 && used > (bins.length - daysToCome) / bins.length);
  const name = group?.label;
  const room =
    left === null
      ? null
      : !name && Math.round(left) < 0
        ? `${wholeMoney(-left)} over your ${month} budget`
        : roomWords(left, name ?? month);
  const when =
    period === "today" && scope.from === scope.through
      ? "today"
      : period === "week"
        ? soFar
          ? "this week"
          : "that week"
        : period === "month"
          ? `in ${month}`
          : "on these dates";
  const total =
    spentCents === 0 && !complete
      ? "Partial total · $0.00 recorded"
      : spentCents === 0 && !group && dashboard.snapshot.contributions?.length
        ? "Spending and adjustments balance out"
        : spentCents === 0
          ? `Nothing spent ${name ? `on ${name} ` : ""}${when}${soFar ? " yet" : ""}`
          : spent < 0
            ? `${wholeMoney(-spent)} came back ${when}`
            : `${wholeMoney(spent)} spent ${name ? `on ${name}` : when}`;
  const change = usual === null ? null : Math.round(spent - usual);
  const compare =
    change === null || !words
      ? null
      : change === 0
        ? `The same as ${words.title}`
        : usualPace
          ? `${wholeMoney(Math.abs(change))} ${change < 0 ? "under" : "over"} ${words.title}`
          : `${wholeMoney(Math.abs(change))} ${change < 0 ? "less" : "more"} than ${words.title}`;
  // With no limit, an open bucket is shown as its part of everything spent.
  const part = name && limit === null && netCents > 0 ? shareWords(spentCents / netCents) : null;
  const whole =
    period === "today"
      ? soFar
        ? "today’s spending"
        : "that day’s spending"
      : period === "week"
        ? `${when}’s spending`
        : period === "month"
          ? `${month}’s spending`
          : "the spending on these dates";
  const share = part && `${part} of ${whole}`;
  // Room comes first once it is short, or when one bucket is open.
  const title = (tight || name ? room : null) ?? (name ? total : (compare ?? room ?? total));
  const days = daysToCome + 1;
  const detail = [
    share && `${share[0].toUpperCase()}${share.slice(1)}`,
    title !== room && room
      ? room
      : name && left !== null && left > 0 && soFar && daysToCome
        ? `About ${wholeMoney(left / days)} a day until ${monthName(scope.from, 1)}`
        : title !== compare && compare
          ? compare
          : title === total
            ? null
            : `${wholeMoney(spent)} ${soFar ? "spent so far" : "spent"}`,
    ...gaps,
  ].filter(Boolean);
  const ceiling = limit !== null ? limit / 100 : part ? netCents / 100 : null;
  const spentLabel =
    limit !== null
      ? `${wholeMoney(spent)} of ${wholeMoney(limit / 100)}`
      : part
        ? `${wholeMoney(spent)}, ${part}`
        : `${wholeMoney(spent)}${soFar ? " so far" : ""}`;
  const drawn = ceiling !== null || (usual !== null && Math.max(usual, spent) > 0);
  const height = name ? bucketArtHeight : spendingArtHeight;
  return {
    palette,
    title,
    detail: detail
      .map((part) => (/[.]$/.test(String(part)) || detail.length === 1 ? part : `${part}.`))
      .join(" "),
    art: drawn ? (
      <SpendingWater
        height={height}
        spent={spent}
        limit={ceiling}
        usual={usual}
        spentLabel={spentLabel}
        usualLabel={words?.line ?? ""}
        tight={tight}
      />
    ) : name ? null : (
      <SpendingClimb
        bins={bins}
        from={formatLocalDate(scope.from)}
        through={formatLocalDate(bins.filter((bin) => !bin.future).at(-1)?.date ?? scope.from)}
      />
    ),
    artHeight: height,
    artLabel: drawn
      ? [
          share ? `${wholeMoney(spent)}, ${share}` : spentLabel,
          usual === null ? null : `${words?.line}, ${wholeMoney(usual)}`,
        ]
          .filter(Boolean)
          .join(". ")
      : undefined,
  };
}

/** Buckets shown before "Show more": three full rows. */
const preview = 6;

const notes = {
  leftOut: (amount: string) => `Uncategorized spending left out: ${amount}`,
  moves: "Moves between your own accounts never count as spending.",
  partial: "Some spending is still missing, so I can’t say how much room each one has.",
};

/** Every bucket or category as a tile that fills as its money is used. */
export function SpendingBuckets({
  dashboard,
  from,
  through,
  onOpen,
}: {
  dashboard: FinanceSpendingDashboard;
  from: string;
  through: string;
  onOpen?: OpenSpendingEvidence;
}) {
  const categoryIcon = useCategoryIcon();
  const [expanded, setExpanded] = useState(false);
  const plan = monthBudget(dashboard);
  const budget = readyBudget(dashboard);
  const limits = new Map(budget?.groups.map((item) => [item.groupId, item]));
  const limited = dashboard.groups.some((group) => limits.get(group.id)?.budgetCents);
  const all = dashboard.groups.reduce((sum, group) => sum + Math.max(0, group.netCents), 0);
  const ranked = [...dashboard.groups].sort((a, b) => b.netCents - a.netCents);
  const hidden = ranked.length - preview;
  const shown = expanded || hidden <= 0 ? ranked : ranked.slice(0, preview);
  return (
    <>
      {ranked.length ? (
        <SheetSection
          title={dashboard.effectiveGrouping === "buckets" ? "Buckets" : "Where it went"}
          action={{
            label: "Edit",
            accessibilityLabel: "Edit budget buckets",
            onPress: () =>
              router.push({
                pathname: "/finance-budget-plan",
                params: { view: "buckets", month: from.slice(0, 7) },
              }),
          }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              rowGap: 10,
            }}
          >
            {shown.map((group, place) => {
              const limit = limits.get(group.id);
              const kind = group.kind ?? "category";
              const icon = categoryIcon(group.label, group.visual?.icon, kind);
              return (
                <BucketTile
                  key={group.id}
                  name={group.label}
                  icon={icon}
                  color={bucketColor(icon, place)}
                  spent={(limit?.budgetCents ? limit.usedCents : group.netCents) / 100}
                  limit={limit?.budgetCents ? limit.budgetCents / 100 : null}
                  share={limited || !all ? null : group.netCents / all}
                  onPress={onOpen ? () => onOpen(group.label, from, through, group.id) : undefined}
                />
              );
            })}
          </View>
        </SheetSection>
      ) : (
        <SheetNote>{spendingCoverage(dashboard).emptyLabel}</SheetNote>
      )}
      {hidden > 0 && (
        <SheetRows>
          <SheetRow
            title={expanded ? "Show fewer" : `Show ${hidden} more`}
            leading={<IconTile icon="views" tone={moneyTone.gray} />}
            onPress={() => setExpanded(!expanded)}
          />
        </SheetRows>
      )}
      {plan && !budget && <SheetNote>{notes.partial}</SheetNote>}
      {dashboard.excludedUncategorizedCents !== 0 && (
        <SheetNote>
          {notes.leftOut(formatMoney(dashboard.excludedUncategorizedCents / 100, "USD"))}
        </SheetNote>
      )}
    </>
  );
}

/** Places a person walks into are visited; everything else is charged. */
const visited = new Set<IconName>(["coffee", "categoryDining", "categoryGroceryCart"]);
const times = (count: number, icon: IconName) =>
  `${count} ${visited.has(icon) ? "visit" : "charge"}${count === 1 ? "" : "s"}`;
/** Shops listed before the small ones are added up. */
const listed = 5;

/** An open bucket by shop, under one readable name each. A shop opens into its charges. */
export function SpendingShops({
  title,
  dashboard,
  reference,
}: {
  title: string;
  dashboard: FinanceSpendingDashboard;
  reference: FinanceSpendingReferenceFilter;
}) {
  const categoryIcon = useCategoryIcon();
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const group = findGroup(dashboard, reference.groupId);
  const icon = categoryIcon(title, group?.visual?.icon, group?.kind ?? "category");
  const ids = group && new Set(group.drillDown?.contributionIds);
  const shops = shopTotals(
    dashboard.snapshot.contributions.filter(
      (item) =>
        item.date >= reference.from && item.date <= reference.through && (!ids || ids.has(item.id)),
    ),
    dashboard.transactions,
  );
  // One small shop is not worth hiding.
  const rest = all || shops.length <= listed + 1 ? [] : shops.slice(listed);
  if (!shops.length) return <SheetNote>{spendingCoverage(dashboard).emptyLabel}</SheetNote>;
  const tile = <IconTile icon={icon} tone={iconTone(icon)} />;
  return (
    <SheetSection title="Where it went">
      <SheetRows>
        {shops.slice(0, shops.length - rest.length).flatMap((shop) => [
          <SheetRow
            key={shop.name}
            title={shop.name}
            detail={times(shop.visits, icon)}
            value={shopMoney(shop.cents)}
            leading={tile}
            accessibilityHint={open === shop.name ? "Hides its charges" : "Shows its charges"}
            onPress={() => setOpen(open === shop.name ? null : shop.name)}
          />,
          ...(open === shop.name
            ? shop.charges.map((charge) => (
                <SheetRow
                  key={charge.id}
                  title={formatLocalDate(charge.date)}
                  value={formatMoney(charge.netCents / 100, "USD")}
                  leading={<View style={{ width: 36 }} />}
                  onPress={() =>
                    router.push({
                      pathname: "/finance-transaction",
                      params: { id: charge.transactionId },
                    })
                  }
                />
              ))
            : []),
        ])}
        {rest.length > 0 && (
          <SheetRow
            title={`${rest.length} more`}
            value={shopMoney(rest.reduce((sum, shop) => sum + shop.cents, 0))}
            leading={tile}
            onPress={() => setAll(true)}
          />
        )}
      </SheetRows>
      <SheetNote>{notes.moves}</SheetNote>
    </SheetSection>
  );
}
/** Whole dollars, except where that would read as nothing. */
const shopMoney = (cents: number) =>
  Math.abs(cents) < 100 ? formatMoney(cents / 100, "USD") : wholeMoney(cents / 100);
