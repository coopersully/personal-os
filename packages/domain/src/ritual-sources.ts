/**
 * What a ritual's Show and Decide steps display (rituals spec, "Kinds of step"). Each source reads
 * an answer its workspace already publishes, the Today glance or the Finance glance, so a ritual
 * never computes its own version of the day. Formatting lives here so web, iPhone and the Mac show
 * the same lines.
 */

import type { FinanceGlance } from "./finance/glance.js";
import { financePlanningEvidenceCurrencySchema } from "./finance/planning-evidence.js";
import type { RitualStepSource } from "./ritual.js";
import type { TodayGlance } from "./today-glance.js";

export type RitualSourceItem = {
  id: string;
  title: string;
  /** One line of context, or null. */
  detail: string | null;
  /** In-app path to the real record, or null when there is nothing to open. */
  path: string | null;
};
export type RitualSourceView = {
  items: RitualSourceItem[];
  /** What the step says when there is nothing to show. */
  empty: string;
  /** Where "Open" goes for the whole source. */
  path: string;
};
export type RitualSourceData = { today?: TodayGlance; finance?: FinanceGlance };

/** Which published answer a source reads. */
export function ritualSourceReads(source: RitualStepSource): "today" | "finance" {
  return source.startsWith("finances.") ? "finance" : "today";
}

const clock = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(
    new Date(at),
  );
const money = (cents: number, currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
const day = (date: string) =>
  new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));

function todayVerdict(glance: TodayGlance): string {
  const { verdict } = glance;
  // What is known to need the person comes first, even while another workspace is behind.
  if (verdict.count > 0)
    return verdict.count === 1 ? "1 thing needs you" : `${verdict.count} things need you`;
  if (verdict.kind === "clear") return "Nothing needs you";
  if (verdict.kind === "stale") return "Nothing needs you so far";
  if (verdict.kind === "not_set_up") return "Today isn’t set up yet";
  return "Some workspaces can’t be read";
}

/** The step's lines, or null until the answer it reads has loaded. */
export function ritualSourceView(
  source: RitualStepSource,
  data: RitualSourceData,
): RitualSourceView | null {
  if (ritualSourceReads(source) === "finance") {
    const glance = data.finance;
    if (!glance) return null;
    if (source === "finances.open_questions")
      return {
        items: glance.openQuestions
          ? [
              {
                id: "open-questions",
                title:
                  glance.openQuestions === 1
                    ? "1 Finance question"
                    : `${glance.openQuestions} Finance questions`,
                detail: "Reviews and approvals waiting on you",
                path: "/finances",
              },
            ]
          : [],
        empty: "Nothing to decide in Finances",
        path: "/finances",
      };
    const items: RitualSourceItem[] = [
      { id: "headline", title: glance.headline, detail: glance.reason, path: "/finances" },
    ];
    const currency = financePlanningEvidenceCurrencySchema.safeParse(glance.currencyCode).data;
    if (glance.leftToSpend && currency)
      items.push({
        id: "left-to-spend",
        title: `${money(glance.leftToSpend.amountCents, currency)} left to spend`,
        detail: glance.leftToSpend.waitingForPay
          ? "Until your paycheck arrives"
          : `Until ${day(glance.leftToSpend.untilDate)}`,
        path: "/finances",
      });
    const billCurrency = financePlanningEvidenceCurrencySchema.safeParse(
      glance.nextBill?.currencyCode,
    ).data;
    if (glance.nextBill && billCurrency)
      items.push({
        id: "next-bill",
        title: `${glance.nextBill.name} · ${money(glance.nextBill.amountCents, billCurrency)}`,
        detail: `Due ${day(glance.nextBill.dueDate)}`,
        path: "/finances",
      });
    return { items, empty: "Finances has nothing to show yet", path: "/finances" };
  }
  const glance = data.today;
  if (!glance) return null;
  if (source === "today.needs_you") {
    const decisions = glance.decisions ?? [];
    const pending = new Set(decisions.map((row) => row.id));
    const rows = [...decisions, ...glance.needsYou.filter((row) => !pending.has(row.id))];
    return {
      items: rows.map((item) => ({
        id: item.id,
        title: item.title,
        detail: pending.has(item.id)
          ? [item.workspace, item.context, item.reason].filter(Boolean).join(" · ")
          : (item.reason ?? item.context),
        path: item.path,
      })),
      empty: "Nothing needs you",
      path: "/today",
    };
  }
  const items: RitualSourceItem[] = [
    {
      id: "verdict",
      title: todayVerdict(glance),
      // Not an all-clear while a workspace is behind.
      detail: glance.verdict.kind === "stale" ? "Some workspaces haven’t updated" : null,
      path: "/today",
    },
  ];
  if (glance.nextEvent)
    items.push({
      id: "next-event",
      title: glance.nextEvent.title,
      detail: glance.nextEvent.leaveBy
        ? `Leave by ${clock(glance.nextEvent.leaveBy, glance.timeZone)}`
        : `At ${clock(glance.nextEvent.startsAt, glance.timeZone)}`,
      path: glance.nextEvent.path,
    });
  for (const item of glance.checklist.filter((entry) => !entry.done))
    items.push({ id: item.id, title: item.title, detail: null, path: item.path });
  if (glance.money)
    items.push({ id: "money", title: glance.money.text, detail: null, path: glance.money.path });
  return { items, empty: "Nothing to show today", path: "/today" };
}

/** The label a step type takes in editors. */
export const ritualSourceLabels: Record<RitualStepSource, string> = {
  "today.glance": "Today at a glance",
  "finances.left_to_spend": "Left to spend and the next bill",
  "today.needs_you": "What needs you today",
  "finances.open_questions": "Open Finance questions",
};
