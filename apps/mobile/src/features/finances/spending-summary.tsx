import type {
  FinanceSpendingDashboard,
  FinanceSpendingReferenceFilter,
  FinanceSpendingScope,
} from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useCategoryIcon } from "./category-look";
import { monthName, roomWords, shareWords, shopTotals, wholeMoney } from "./money-pictures";
import { formatLocalDate, formatMoney } from "./presentation";
import { daysBetween, type SpendingPeriod } from "./spending-math";
import { BucketTile, SpendingClimb, SpendingWater, spendingArtHeight } from "./spending-picture";
import type { OpenSpendingEvidence } from "./spending-views";
import { Card, Copy, FinanceRow, Section } from "./ui";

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

const counted = (dashboard: FinanceSpendingDashboard) =>
  dashboard.snapshot.coverage === "complete" && !dashboard.currency.unsupported.length;

const findGroup = (dashboard: FinanceSpendingDashboard, id: string | null) =>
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
    const days = daysBetween(compared.from, compared.through);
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
  compared,
  period,
  groupId,
  today,
  state,
  dark,
}: {
  /** The whole period, so its budget matches and the days still to come are known. */
  dashboard: FinanceSpendingDashboard | undefined;
  previous: FinanceSpendingDashboard | undefined;
  compared: Pick<FinanceSpendingScope, "from" | "through"> | undefined;
  period: SpendingPeriod;
  /** The bucket that is open, if one is. */
  groupId: string | null;
  /** The person's own day, which says whether the period is still running. */
  today: string | null;
  /** Why there is no dashboard yet. */
  state: "loading" | "failed" | "timezone" | "dates";
  dark: boolean;
}): PictureProps {
  if (!dashboard)
    return {
      palette: picturePalette.fog,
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
  const palette = dark ? picturePalette.mintDark : picturePalette.mint;
  const group = findGroup(dashboard, groupId);
  const budget = readyBudget(dashboard);
  const daysToCome = bins.filter((bin) => bin.future).length;
  const soFar = today !== null && scope.from <= today && today <= scope.through;
  const month = monthName(scope.from);
  const complete = counted(dashboard);
  const gaps = [
    complete ? null : "Some spending is still missing, so this may be low.",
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
  const words = compared && comparisonWords(period, compared, soFar, !daysToCome);
  // A budget may count other accounts than this page does. Then the two can't share a drawing.
  const previousCents = group
    ? (findGroup(previous ?? dashboard, group.id)?.netCents ?? 0)
    : (previous?.snapshot.netCents ?? 0);
  const usual =
    previous && words && complete && counted(previous) && Math.abs(shownCents - spentCents) < 100
      ? previousCents / 100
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
    Math.round(spent) === 0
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
  return {
    palette,
    title,
    detail: detail
      .map((part) => (/[.]$/.test(String(part)) || detail.length === 1 ? part : `${part}.`))
      .join(" "),
    art: drawn ? (
      <SpendingWater
        spent={spent}
        limit={ceiling}
        usual={usual}
        spentLabel={spentLabel}
        usualLabel={words?.line ?? ""}
        tight={tight}
        dark={dark}
      />
    ) : name ? null : (
      <SpendingClimb
        bins={bins}
        from={formatLocalDate(scope.from)}
        through={formatLocalDate(bins.filter((bin) => !bin.future).at(-1)?.date ?? scope.from)}
        dark={dark}
      />
    ),
    artHeight: spendingArtHeight,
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
        <Section
          title={dashboard.effectiveGrouping === "buckets" ? "Buckets" : "Where it went"}
          action={
            <SettingsAccentProvider workspace="finances">
              <Action
                label="Edit"
                accessibilityLabel="Edit budget buckets"
                onPress={() =>
                  router.push({
                    pathname: "/finance-budget-plan",
                    params: { view: "buckets", month: from.slice(0, 7) },
                  })
                }
              />
            </SettingsAccentProvider>
          }
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "space-between",
              rowGap: 10,
            }}
          >
            {shown.map((group) => {
              const limit = limits.get(group.id);
              return (
                <BucketTile
                  key={group.id}
                  name={group.label}
                  icon={categoryIcon(group.label, group.visual?.icon, group.kind ?? "category")}
                  spent={(limit?.budgetCents ? limit.usedCents : group.netCents) / 100}
                  limit={limit?.budgetCents ? limit.budgetCents / 100 : null}
                  share={limited || !all ? null : group.netCents / all}
                  onPress={onOpen ? () => onOpen(group.label, from, through, group.id) : undefined}
                />
              );
            })}
          </View>
        </Section>
      ) : (
        <Card>
          <Copy secondary>No spending in this period.</Copy>
        </Card>
      )}
      {hidden > 0 && (
        <Card rows>
          <FinanceRow
            title={expanded ? "Show fewer" : `Show ${hidden} more`}
            icon="views"
            onPress={() => setExpanded(!expanded)}
          />
        </Card>
      )}
      {plan && !budget && (
        <Copy secondary>
          Some spending is still missing, so I can’t say how much room each one has.
        </Copy>
      )}
      {dashboard.excludedUncategorizedCents !== 0 && (
        <Copy secondary>
          Uncategorized spending left out:{" "}
          {formatMoney(dashboard.excludedUncategorizedCents / 100, "USD")}
        </Copy>
      )}
    </>
  );
}

/** The open part of the summary by shop, before the list of every charge. */
export function SpendingShops({
  title,
  dashboard,
  reference,
}: {
  title: string;
  dashboard: FinanceSpendingDashboard;
  reference: FinanceSpendingReferenceFilter;
}) {
  const icon = useCategoryIcon()(title);
  const group = findGroup(dashboard, reference.groupId);
  const ids = group && new Set(group.drillDown?.contributionIds);
  const shops = shopTotals(
    dashboard.snapshot.contributions.filter(
      (item) =>
        item.date >= reference.from && item.date <= reference.through && (!ids || ids.has(item.id)),
    ),
    dashboard.transactions,
  );
  const rest = shops.slice(shops.length > 6 ? 5 : 6);
  const count = (charges: number) => `${charges} ${charges === 1 ? "charge" : "charges"}`;
  return (
    <Section title={title}>
      {shops.length > 0 && (
        <Card rows>
          {shops.slice(0, rest.length ? 5 : 6).map((shop) => (
            <FinanceRow
              key={shop.name}
              title={shop.name}
              subtitle={count(shop.visits)}
              icon={icon}
              value={formatMoney(shop.cents / 100, "USD")}
            />
          ))}
          {rest.length > 0 && (
            <FinanceRow
              title={`${rest.length} more`}
              subtitle={count(rest.reduce((sum, shop) => sum + shop.visits, 0))}
              icon={icon}
              value={formatMoney(rest.reduce((sum, shop) => sum + shop.cents, 0) / 100, "USD")}
            />
          )}
        </Card>
      )}
    </Section>
  );
}
