import type { FinanceBudgetVersion, FinanceRecurringOccurrence } from "@personal-os/domain";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { openOccurrences } from "./cashflow-rules";
import { bandTargets, monthName, type PlanBand, planBands, wholeMoney } from "./money-pictures";
import { PaycheckStream, planArtHeight } from "./plan-picture";

const longDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

const bandWords = (band: PlanBand) => `${band.label} ${wholeMoney(band.amount)}`;

/** What the plan's money is for. The plan is monthly, so the sentence is about the month. */
export function planPicture({
  plan,
  month,
  nextPayday,
  failed,
  onBand,
}: {
  /** Undefined while it loads, null when there is none. */
  plan: FinanceBudgetVersion | null | undefined;
  /** The month the person is in, as `YYYY-MM`. */
  month: string | undefined;
  nextPayday: string | null | undefined;
  failed: boolean;
  /** Opens the part of the plan that was tapped. */
  onBand?: (key: PlanBand["key"]) => void;
}): PictureProps {
  if (!plan)
    return {
      palette: plan === undefined && !failed ? picturePalette.checking : picturePalette.fog,
      waiting: plan === undefined && !failed,
      title:
        plan === null
          ? "Your money has no plan yet"
          : failed
            ? "I couldn’t load your plan"
            : "Getting your plan",
      detail: plan === null ? "Make one, and each dollar gets a job before it lands." : undefined,
      art: () => null,
      artHeight: plan === null ? 80 : planArtHeight,
    };
  const bands = planBands(plan.allocations);
  // An approved plan carries on until another replaces it.
  const name = monthName(
    month && plan.status === "active" && month > plan.effectiveFrom ? month : plan.effectiveFrom,
  );
  const spare = Math.round(plan.balanceDelta);
  return {
    palette: spare < 0 ? picturePalette.tight : picturePalette.okay,
    title: {
      active: `${name}’s money has a job`,
      proposed: `A plan for ${name} is ready to review`,
      incomplete: `The plan for ${name} isn’t finished`,
      retired: `This was the plan for ${name}`,
    }[plan.status],
    figure: wholeMoney(plan.allocatedTotal),
    detail:
      [
        spare > 0 ? `${wholeMoney(spare)} still needs a job.` : null,
        spare < 0 ? `That’s ${wholeMoney(-spare)} more than comes in.` : null,
        !spare && bands.length > 1 && bands[0].key === "bills" ? "Bills first, then you." : null,
        nextPayday ? `The next paycheck lands ${longDate(nextPayday)}.` : null,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
    art: (height) => <PaycheckStream bands={bands} height={height} />,
    artHeight: planArtHeight,
    ...(onBand && bands.length
      ? {
          spots: (height: number) =>
            bandTargets(bands, height).map(({ key, ...place }, index) => ({
              ...place,
              id: key,
              label: `Change ${bandWords(bands[index])}`,
              onPress: () => onBand(key),
            })),
        }
      : { artLabel: bands.map(bandWords).join(", ") || undefined }),
  };
}

/** What is expected in the next 30 days. The tab has its own words and no drawing. */
export function cashflowPicture({
  occurrences,
  failed,
}: {
  /** Undefined until it has loaded, or when it can't. */
  occurrences: readonly FinanceRecurringOccurrence[] | undefined;
  failed: boolean;
}): PictureProps {
  const page = { palette: picturePalette.okay, art: null, artHeight: 44 };
  if (!occurrences)
    return {
      ...page,
      palette: failed ? picturePalette.fog : picturePalette.checking,
      waiting: !failed,
      title: failed ? "I couldn’t load your cash flow" : "The next 30 days",
    };
  const open = openOccurrences(occurrences);
  if (!open.length) return { ...page, title: "Nothing is scheduled in the next 30 days" };
  const known = open.filter((item) => item.remainingExpectedCents !== null);
  const currencies = new Set(known.map((item) => item.currencyCode));
  const [currency] = currencies;
  const sum = (income: boolean) =>
    known
      .filter((item) => (item.source.kind === "income") === income)
      .reduce((cents, item) => cents + (item.remainingExpectedCents ?? 0), 0) / 100;
  const missing = open.length - known.length;
  return {
    ...page,
    title: "The next 30 days",
    detail:
      [
        currencies.size === 1
          ? `${wholeMoney(sum(true), currency)} expected in and ${wholeMoney(sum(false), currency)} expected out.`
          : null,
        missing
          ? `${missing} ${missing === 1 ? "item has" : "items have"} no expected amount yet.`
          : null,
      ]
        .filter(Boolean)
        .join(" ") || undefined,
  };
}
