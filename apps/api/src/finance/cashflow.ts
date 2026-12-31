import { dayNumber, nextPayCalendarDate } from "@personal-os/domain";
export type CashflowCadence =
  "biweekly" | "irregular" | "monthly" | "quarterly" | "weekly" | "yearly";

type DatedRecord = { effectiveDate: string };

/** Returns the most recent record that was in effect on the requested calendar date. */
export function selectEffectiveRecord<T extends DatedRecord>(records: readonly T[], asOf: string) {
  return records
    .filter((record) => record.effectiveDate <= asOf)
    .toSorted((left, right) => right.effectiveDate.localeCompare(left.effectiveDate))[0];
}

/** Infers a cadence only from at least three distinct dates with a bounded interval spread. */
export function cadenceFromDates(dates: readonly string[]) {
  const sorted = [...new Set(dates)].toSorted();
  if (sorted.length < 3) return null;
  const intervals = sorted.slice(1).map((date, index) => {
    const prior = sorted[index];
    return Math.round(
      (Date.parse(`${date}T12:00:00Z`) - Date.parse(`${prior}T12:00:00Z`)) / 86_400_000,
    );
  });
  const average = intervals.reduce((total, value) => total + value, 0) / intervals.length;
  const spread = Math.max(...intervals) - Math.min(...intervals);
  const cadence: CashflowCadence =
    average >= 6 && average <= 9
      ? "weekly"
      : average >= 12 && average <= 17
        ? "biweekly"
        : average >= 26 && average <= 33
          ? "monthly"
          : average >= 85 && average <= 100
            ? "quarterly"
            : average >= 350 && average <= 380
              ? "yearly"
              : "irregular";
  return {
    average,
    cadence,
    regular: cadence !== "irregular" && spread <= Math.max(3, average * 0.18),
  } as const;
}

const dayMs = 86_400_000;

/** One deposit off a fourteen-day rhythm is a holiday, not evidence of another schedule. */
function mostlyFortnightly(dates: readonly string[]) {
  const counts = new Map<number, number>();
  for (const date of dates) {
    const phase = Math.floor(dayNumber(date)) % 14;
    counts.set(phase, (counts.get(phase) ?? 0) + 1);
  }
  return Math.max(...counts.values()) >= dates.length - 1;
}

type PaydayFit = { exact: number; holidays: number };
const explainsBetter = (next: PaydayFit, best: PaydayFit | null) =>
  !best ||
  next.holidays < best.holidays ||
  (next.holidays === best.holidays && next.exact > best.exact);

/** How many days early a deposit can be: a Saturday or Sunday payday pays on Friday or Monday. */
function weekendMoves(payday: string) {
  const weekday = new Date(dayNumber(payday) * dayMs).getUTCDay();
  return weekday === 6 ? [1, -2] : weekday === 0 ? [2, -1] : [0];
}

/**
 * Follows two calendar paydays through every deposit in order. Payroll moves a weekend payday to
 * the nearest weekday, and a bank holiday can move one weekday payday, so the deposit may differ
 * from the payday it belongs to. Returns the payday of the last deposit.
 */
function followSemimonthly(dates: readonly string[], anchors: readonly [number, number]) {
  const first = dates[0] as string;
  let best: (PaydayFit & { last: string }) | null = null;
  for (let shift = -2; shift <= 3; shift++) {
    let payday: string | null = new Date((dayNumber(first) + shift) * dayMs)
      .toISOString()
      .slice(0, 10);
    if (!nextPayCalendarDate(payday, "semimonthly", anchors)) continue;
    let exact = 0;
    let holidays = 0;
    let last = payday;
    for (const date of dates) {
      if (!payday) break;
      const early = dayNumber(payday) - dayNumber(date);
      if (early === 0) exact++;
      else if (early > 3 || early < -2) holidays = 2;
      else if (!weekendMoves(payday).includes(early)) holidays++;
      last = payday;
      payday = nextPayCalendarDate(payday, "semimonthly", anchors);
    }
    if (holidays <= 1 && exact >= 2 && explainsBetter({ exact, holidays }, best))
      best = { last, exact, holidays };
  }
  return best;
}

/** Finds the pair of paydays that explains the most deposits exactly. */
function semimonthlyPaydays(dates: readonly string[]) {
  const seen = [...new Set(dates.map((date) => Number(date.slice(8))))].sort((a, b) => a - b);
  let best: (PaydayFit & { days: [number, number]; last: string }) | null = null;
  // Month end shows up as the 28th, 30th or 31st. When it explains every deposit it is the payday.
  for (const first of seen.filter((day) => day <= 27)) {
    const monthEnd = followSemimonthly(dates, [first, 31]);
    if (monthEnd && !monthEnd.holidays && dates.some((date) => Number(date.slice(8)) >= 28))
      return { days: [first, 31] as [number, number], last: monthEnd.last };
  }
  for (const first of seen.filter((day) => day <= 27))
    for (const second of seen.filter((day) => day > first)) {
      const match = followSemimonthly(dates, [first, second]);
      if (match && explainsBetter(match, best)) best = { days: [first, second], ...match };
    }
  return best ?? driftingPaydays(dates);
}

/** How far a deposit can sit from its payday when pay comes a few business days early. */
const driftDays = 2;

/**
 * Early direct deposit counts back business days from the payday, so weekends and holidays move
 * most deposits by a day or two. Each deposit still belongs to its own payday, in order. Finds the
 * pair of days closest to all of them, and needs five deposits because no date has to be exact.
 */
function driftingPaydays(dates: readonly string[]) {
  if (dates.length < 5) return null;
  let best: { days: [number, number]; last: string; worst: number; total: number } | null = null;
  for (let first = 1; first <= 27; first++)
    // Paydays closer together than this are not twice a month.
    for (let second = first + 11; second <= Math.min(31, first + 19); second++) {
      const days: [number, number] = [first, second];
      let payday: string | null = nearestPayday(dates[0] as string, days);
      let last = payday;
      let worst = 0;
      let total = 0;
      for (const date of dates) {
        if (!payday) {
          worst = Number.POSITIVE_INFINITY;
          break;
        }
        const off = Math.abs(dayNumber(payday) - dayNumber(date));
        worst = Math.max(worst, off);
        total += off;
        last = payday;
        payday = nextPayCalendarDate(payday, "semimonthly", days);
      }
      if (
        worst <= driftDays &&
        (!best || worst < best.worst || (worst === best.worst && total < best.total))
      )
        best = { days, last, worst, total };
    }
  return best;
}

function nearestPayday(date: string, days: readonly [number, number]) {
  const paydays = days.map((day) => monthlyPaydayOf(date, day));
  const off = (value: string) => Math.abs(dayNumber(value) - dayNumber(date));
  return paydays.reduce((near, value) => (off(value) < off(near) ? value : near));
}

/** The payday on `day` nearest a monthly deposit. A weekend can move the deposit itself. */
function monthlyPaydayOf(deposit: string, day: number) {
  const [year, month] = deposit.split("-").map(Number) as [number, number];
  const paydays = [-1, 0, 1].map((offset) => {
    const last = new Date(Date.UTC(year, month + offset, 0)).getUTCDate();
    return new Date(Date.UTC(year, month - 1 + offset, Math.min(day, last)))
      .toISOString()
      .slice(0, 10);
  });
  const distance = (date: string) => Math.abs(dayNumber(date) - dayNumber(deposit));
  return paydays.reduce((best, date) => (distance(date) < distance(best) ? date : best));
}

/**
 * The day of the month that explains the most deposits. Pay due on the 1st arrives on the 30th or
 * 31st when the 1st is a weekend, so the latest day seen isn't always the payday.
 */
function monthlyPayday(dates: readonly string[]) {
  const days = [...new Set(dates.map((date) => Number(date.slice(8))))].sort((a, b) => b - a);
  let best = { day: days[0] as number, explained: -1, exact: -1 };
  for (const day of days) {
    let explained = 0;
    let exact = 0;
    for (const date of dates) {
      const payday = monthlyPaydayOf(date, day);
      const early = dayNumber(payday) - dayNumber(date);
      if (early === 0) exact++;
      if (early === 0 || weekendMoves(payday).includes(early)) explained++;
    }
    if (explained > best.explained || (explained === best.explained && exact > best.exact))
      best = { day, explained, exact };
  }
  return best.day;
}

/** The payday after the last deposit, in step with the others. A holiday can move one deposit. */
function nextSteadyPayday(dates: readonly string[], step: 7 | 14) {
  const numbers = dates.map((date) => Math.floor(dayNumber(date)));
  const usual = numbers.find(
    (own) => numbers.filter((other) => (other - own) % step === 0).length >= numbers.length - 1,
  );
  const last = numbers.at(-1);
  if (usual === undefined || last === undefined) return null;
  const payday = usual + Math.round((last - usual) / step) * step;
  return Math.abs(payday - last) > 3
    ? null
    : new Date((payday + step) * dayMs).toISOString().slice(0, 10);
}

/** Two stable calendar days in successive months differ from fourteen-day intervals.
 * Ambiguous near-fortnightly samples stay available for review at low confidence. */
export function payCadenceFromDates(dates: readonly string[]) {
  const sorted = [...new Set(dates)].sort();
  const cadence = cadenceFromDates(sorted);
  if (!cadence) return null;
  if (cadence.cadence === "monthly") {
    const day = monthlyPayday(sorted);
    const own = monthlyPaydayOf(sorted.at(-1) as string, day);
    return { ...cadence, days: [day], next: nextPayCalendarDate(own, "monthly", [day]) };
  }
  if (cadence.cadence === "weekly")
    return { ...cadence, days: null, next: nextSteadyPayday(sorted, 7) };
  if (cadence.cadence !== "biweekly") return { ...cadence, days: null };
  const fortnightly = sorted.every(
    (date, i) =>
      i === 0 || Date.parse(date) - Date.parse(sorted[i - 1] as string) === 14 * 86400000,
  );
  if (sorted.length >= 4 && !mostlyFortnightly(sorted)) {
    const paydays = semimonthlyPaydays(sorted);
    if (paydays)
      return {
        ...cadence,
        cadence: "semimonthly" as const,
        regular: true,
        days: paydays.days,
        next: nextPayCalendarDate(paydays.last, "semimonthly", paydays.days),
      };
  }
  return { ...cadence, regular: fortnightly, days: null, next: nextSteadyPayday(sorted, 14) };
}

type ForecastEvent = {
  amount: number;
  date: string | null;
  kind: "income" | "obligation";
};

/**
 * Simulates dated income and obligations through the horizon. Same-day obligations
 * are applied before income so the result remains a conservative planning signal.
 */
export function forecastCashflow({
  asOf,
  cash,
  horizon,
  income,
  obligations,
}: {
  asOf: string;
  cash: number;
  horizon: string | null;
  income: readonly ForecastEvent[];
  obligations: readonly ForecastEvent[];
}) {
  const today = asOf.slice(0, 10);
  const events = [...income, ...obligations]
    .filter(
      (event) =>
        event.date !== null && event.date >= today && (horizon === null || event.date <= horizon),
    )
    .toSorted((left, right) => {
      const dateOrder = (left.date ?? "").localeCompare(right.date ?? "");
      if (dateOrder !== 0) return dateOrder;
      // On the same date, reserve outgoing money before assuming an incoming deposit clears.
      return left.kind === right.kind ? 0 : left.kind === "obligation" ? -1 : 1;
    });
  let runningBalance = cash;
  let lowestBalance = cash;
  let lowestDate = horizon ? today : null;
  for (const event of events) {
    runningBalance += event.kind === "income" ? event.amount : -event.amount;
    if (runningBalance < lowestBalance) {
      lowestBalance = runningBalance;
      lowestDate = event.date;
    }
  }
  return {
    lowestBalance,
    lowestDate,
    projectedBalance: horizon ? runningBalance : null,
    upcomingIncome: events
      .filter((event) => event.kind === "income")
      .reduce((total, event) => total + event.amount, 0),
    upcomingObligations: events
      .filter((event) => event.kind === "obligation")
      .reduce((total, event) => total + event.amount, 0),
  };
}

type CashflowAlert = {
  id: string;
  incomeStreamId: string | null;
  recurringObligationId: string | null;
  type: string;
};
type ExpectedCashflow = { id: string; nextExpectedDate: string | null; status: string };

/** Finds open missing-activity alerts whose underlying active schedule is no longer overdue. */
export function obsoleteMissingAlertIds({
  alerts,
  incomeStreams,
  obligations,
  today,
}: {
  alerts: readonly CashflowAlert[];
  incomeStreams: readonly ExpectedCashflow[];
  obligations: readonly ExpectedCashflow[];
  today: string;
}) {
  const streamById = new Map(incomeStreams.map((stream) => [stream.id, stream]));
  const obligationById = new Map(obligations.map((obligation) => [obligation.id, obligation]));
  const isOverdue = (item: ExpectedCashflow | undefined) =>
    item?.status === "active" && item.nextExpectedDate !== null && item.nextExpectedDate < today;
  return alerts.flatMap((alert) => {
    const related =
      alert.type === "income_missing"
        ? streamById.get(alert.incomeStreamId ?? "")
        : alert.type === "recurring_missing"
          ? obligationById.get(alert.recurringObligationId ?? "")
          : undefined;
    return isOverdue(related) ? [] : [alert.id];
  });
}
