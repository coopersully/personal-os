import type { CalendarEvent } from "@personal-os/domain";
import { type HomeRule, homeEvents, homeName, homeRule, shortZoneName } from "./away";
import { type Clash, spanWords } from "./clash";
import { shorten } from "./day-sky";
import type { MaybeSame } from "./same-event";

/*
 * The questions Calendar asks on Next, in words. Each one also gives the page its headline while it
 * is the first in line and nothing is about to start.
 */

type Words = {
  key: string;
  title: string;
  detail: string;
  question: string;
  reason: string;
  yes: string;
  no: string;
};
export type AwayQuestion = Words & {
  kind: "away";
  zone: string;
  rule: HomeRule;
  events: CalendarEvent[];
};
export type ClashQuestion = Words & { kind: "clash"; clash: Clash };
export type PairQuestion = Words & { kind: "pair"; pair: MaybeSame };
export type CalendarQuestion = AwayQuestion | ClashQuestion | PairQuestion;

const weekday = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(new Date(instant));

/** Whether to hide what is at home, once per trip. Null when nothing at home is left to hide. */
export function awayQuestion(
  events: readonly CalendarEvent[],
  away: { timeZone: string; home: string },
  homeLabel: string | null | undefined,
  now: Date,
): AwayQuestion | null {
  const rule = homeRule(events, away.home, now);
  const atHome = homeEvents(events, rule, now);
  if (!atHome.length) return null;
  const zone = shortZoneName(away.timeZone, now);
  const home = homeName(homeLabel, away.home);
  const count = atHome.length;
  return {
    kind: "away",
    key: `away-${away.timeZone}`,
    zone: away.timeZone,
    rule,
    events: atHome,
    title: `You’re on ${zone} time${rule.until ? ` until ${weekday(rule.until, away.timeZone)}` : ""}`,
    detail: `Times now show in ${zone}. ${count} ${home} event${count === 1 ? " is" : "s are"} still on your calendar.`,
    question: `Hide ${home} events while you’re away?`,
    reason: "They come back when you’re home. Nobody is told.",
    yes: `Hide ${count}`,
    no: "Keep them",
  };
}

/** A clock time without minutes it doesn't need: "8" or "7:30". */
const at = (instant: string, timeZone: string) =>
  spanWords(instant, instant, timeZone).split(" to ")[0] as string;

export function clashQuestion(clash: Clash, timeZone: string): ClashQuestion {
  const span = spanWords(clash.startsAt, clash.endsAt, timeZone);
  const other = shorten(clash.other.title, 40);
  if (clash.kind === "move") {
    const title = shorten(clash.event.title, 40);
    return {
      kind: "clash",
      key: clash.key,
      clash,
      title: `${title} runs into ${other}`,
      detail: `They’re at the same time. You’re free ${span}.`,
      question: `Move “${title}” to ${span}?`,
      reason: "Only you are on it, so nobody is told.",
      yes: "Move it",
      no: "Leave it",
    };
  }
  const task = shorten(clash.task.title, 40);
  const before = Date.parse(clash.endsAt) <= Date.parse(clash.other.startsAt);
  return {
    kind: "clash",
    key: clash.key,
    clash,
    title: `${other} runs into “${task}”`,
    detail: `It’s due at ${at(clash.task.dueAt, timeZone)}. You have time before.`,
    question: `Hold ${span} for “${task}”?`,
    reason: before
      ? `You’d be done before ${other} at ${at(clash.other.startsAt, timeZone)}.`
      : `You’d be done by ${at(clash.endsAt, timeZone)}.`,
    yes: "Hold it",
    no: "Don’t hold",
  };
}

export function pairQuestion(pair: MaybeSame): PairQuestion {
  return {
    kind: "pair",
    key: `pair-${pair.key}`,
    pair,
    title: `Is this one ${pair.kind} or two?`,
    detail: "I merge on my own only when I’m sure.",
    question: `Same ${pair.kind}?`,
    reason: pair.reason,
    yes: "Same one",
    no: "Keep both",
  };
}
