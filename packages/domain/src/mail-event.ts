/**
 * Finds the one event a plain email is about, such as a class on Saturday at 7. It runs without a
 * model, so it only answers when the email gives a date and a time and is about a single day. The
 * person checks the result before anything is saved.
 */

import { readableText } from "./readable-text.js";
import {
  addLocalDays,
  type LocalDate,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
} from "./time.js";

export type DetectedMailEvent = {
  title: string;
  startsAt: string;
  /** Null when the email names no end. */
  endsAt: string | null;
  timezone: string;
  location: string | null;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const month =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const weekday =
  "(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)";
const datePattern = new RegExp(
  [
    `\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,?\\s+(20\\d{2})\\b)?`,
    `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${month}(?=[\\s,.]|$)(?:,?\\s+(20\\d{2})\\b)?`,
    `\\b(20\\d{2})-(\\d{2})-(\\d{2})\\b`,
    `\\b(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?\\b`,
    `\\b(today|tonight|tomorrow)\\b`,
    `\\b${weekday}\\b\\.?`,
  ].join("|"),
  "gi",
);
const meridiem = "([ap])\\.?m\\b\\.?";
const zone = "(?:\\s*\\(?\\b(E[SD]?T|C[SD]?T|M[SD]?T|P[SD]?T|GMT|UTC|BST|CES?T)\\b)?";
const rangePattern = new RegExp(
  `\\b(\\d{1,2})(?::([0-5]\\d))?\\s*(?:${meridiem})?${zone}\\)?\\s*(?:-|–|—|to|until|till)\\s*(\\d{1,2})(?::([0-5]\\d))?\\s*${meridiem}`,
  "i",
);
const timePattern = new RegExp(
  `\\b(\\d{1,2})(?::([0-5]\\d))?\\s*${meridiem}|\\b(0\\d|1\\d|2[0-3]):([0-5]\\d)\\b(?:\\s*(?:-|–|—|to)\\s*(0\\d|1\\d|2[0-3]):([0-5]\\d)\\b)?|\\b(noon)\\b`,
  "i",
);
const zoneAfter = /^\s*\(?(E[SD]?T|C[SD]?T|M[SD]?T|P[SD]?T|GMT|UTC|BST|CES?T)\b/;
const ZONES: Record<string, string> = {
  E: "America/New_York",
  C: "America/Chicago",
  M: "America/Denver",
  P: "America/Los_Angeles",
  G: "UTC",
  U: "UTC",
  B: "Europe/London",
};
/** Words that make a date something other than when to be somewhere. */
const notAnEvent =
  /\b(?:available|due|deadline|expir\w*|ends?|ending|closes?|valid|deliver\w*|arriv\w*|ship\w*|renew\w*|billed|charged|charge|payment|posted|updated|sent|received|created|placed|last|since|sale|save|order\w*|every|next)\b[^.!?\n]*$|\b(?:by|before|until|till|through)\s*(?:the\s+)?$/i;
/** Between a date and a time: the time is a deadline, or belongs to the next sentence. */
const anotherTime =
  /\b(?:by|before|until|till|rsvp|deadline|due|closes?|respond|reply)\b|[.!?]\s+(?!(?:time|when|from|at|starts?|starting|begins?|doors)\b)[a-z]/i;
const labelled = /(?:^|\n)\s*(?:when|date(?: and time)?|time)\s*:?\s*\n?[^\n]{0,30}$/i;
const place =
  /(?:^|\n)[ \t]*(?:where|location|venue|address|place)[ \t]*(?::[ \t]*\n?|\n)[ \t]*([^\n]{3,200})/i;
/** "430 Main St, New York, NY 10001": a street address that ends in its state and ZIP code. */
const streetAddress = /^\d[^\n]{3,120},\s*([A-Z])\.?([A-Z])\.?,?\s*\d{5}\b/;
/** States that keep one time zone throughout. The rest are read in the person's own zone. */
const STATE_ZONES: [string, string][] = [
  ["America/New_York", "CT DC DE GA MA MD ME NC NH NJ NY OH PA RI SC VA VT WV"],
  ["America/Chicago", "AL AR IA IL LA MN MO MS OK WI"],
  ["America/Denver", "CO MT NM UT WY"],
  ["America/Los_Angeles", "CA WA"],
];
const meetingLink =
  /https:\/\/(?:[\w-]+\.)?(?:zoom\.us\/j|meet\.google\.com|teams\.microsoft\.com\/l\/meetup-join)\/[^\s<>")\]]+/i;
const SCANNED = 12_000;

const zoneName = (abbreviation: string | undefined) => {
  const name = abbreviation?.toUpperCase();
  return name ? (name.startsWith("CE") ? "Europe/Paris" : ZONES[name[0] ?? ""]) : undefined;
};
const index = (names: string[], value: string) => names.indexOf(value.slice(0, 3).toLowerCase());
const hour24 = (hour: number, half: string) => (hour % 12) + (half.toLowerCase() === "p" ? 12 : 0);
const weekdayOf = (date: LocalDate) =>
  new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
const real = (date: LocalDate) =>
  localDateToIso(addLocalDays(date, 0)) === localDateToIso(date) ? date : null;

/** The line mailing tools put above an email, such as "Having trouble viewing this email? Click here". */
const viewOnline =
  /^\s*(?:(?:having )?(?:trouble|problems) (?:viewing|reading|seeing) this\b|(?:can['’]?t|cannot|unable to) (?:see|view|read) this (?:e-?mail|message)\b|view (?:(?:this )?(?:e-?mail|message) |it )?(?:online|(?:in|with|as) (?:a|your) (?:web ?)?(?:browser|page)|in browser)\b).{0,100}?\s*$/i;

/** What the sender wrote in this message: the quoted conversation under a reply is left out. */
export function mailOwnText(bodyText: string): string {
  const text = readableText(bodyText.slice(0, SCANNED * 4));
  const quoted = text.search(
    /(?:^|\n)[ \t]*(?:On [^\n]{5,200}(?:\n[^\n]{0,200})?wrote:|-{2,} ?Original Message ?-{2,}|_{10,})/,
  );
  return (quoted >= 0 ? text.slice(0, quoted) : text)
    .split("\n")
    .filter((line) => !/^\s*>/.test(line) && !viewOnline.test(line))
    .join("\n")
    .trim();
}

function dayOf(match: RegExpExecArray, received: LocalDate, american: boolean): LocalDate | null {
  const [, monthA, dayA, yearA, dayB, monthB, yearB, isoY, isoM, isoD, first, second, short] =
    match;
  const relative = match[13]?.toLowerCase();
  const named = match[14];
  if (relative) return addLocalDays(received, relative === "tomorrow" ? 1 : 0);
  if (named) return addLocalDays(received, (index(WEEKDAYS, named) - weekdayOf(received) + 7) % 7);
  if (isoY) return real({ year: Number(isoY), month: Number(isoM), day: Number(isoD) });
  let year = yearA ?? yearB;
  let day = Number(dayA ?? dayB);
  let monthNumber = index(MONTHS, monthA ?? monthB ?? "") + 1;
  if (first && second) {
    const [a, b] = [Number(first), Number(second)];
    if (a <= 12 && b <= 12 && a !== b && !american) return null;
    [monthNumber, day] = a > 12 ? [b, a] : [a, b];
    year = short && (short.length === 2 ? `20${short}` : short);
  }
  if (monthNumber < 1 || monthNumber > 12 || !day) return null;
  if (year) return real({ year: Number(year), month: monthNumber, day });
  // A date with no year is the coming one, unless it only just passed. In January that is often
  // last year's: "December 28" is last week, not next winter.
  const recent = localDateToIso(addLocalDays(received, -60));
  for (const candidate of [received.year - 1, received.year, received.year + 1]) {
    const date = real({ year: candidate, month: monthNumber, day });
    if (date && localDateToIso(date) >= recent) return date;
  }
  return null;
}

/** The address written just under a date and time, with the venue's name when that comes first. */
function addressUnder(text: string): { place: string; zone: string | undefined } | null {
  const lines = text
    .split("\n")
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 2);
  const at = lines.findIndex((line) => streetAddress.test(line));
  const match = streetAddress.exec(lines[at] ?? "");
  if (!match) return null;
  const state = `${match[1]}${match[2]}`;
  const venue = at === 1 ? lines[0]?.split("|")[0]?.trim() : "";
  return {
    place: [venue, match[0]].filter(Boolean).join(", ").slice(0, 200),
    zone: STATE_ZONES.find(([, states]) => states.split(" ").includes(state))?.[0],
  };
}

type Clock = { at: number; start: number; end: number | null; zone?: string };

function clockIn(text: string): Clock | null {
  const range = rangePattern.exec(text);
  const single = timePattern.exec(text);
  if (range && (!single || range.index <= single.index)) {
    const [, h, m, half, abbreviation, endH, endM, endHalf = "p"] = range;
    if (Number(h) > 12 || Number(endH) > 12 || !Number(h) || !Number(endH)) return null;
    const end = hour24(Number(endH), endHalf) * 60 + Number(endM ?? 0);
    let start = hour24(Number(h), half ?? endHalf) * 60 + Number(m ?? 0);
    // "11-1 PM" starts in the morning.
    if (!half && start > end) start = (start + 720) % 1440;
    const after = zoneAfter.exec(text.slice(range.index + range[0].length))?.[1];
    const named = zoneName(abbreviation ?? after);
    return { at: range.index, start, end, ...(named && { zone: named }) };
  }
  if (!single) return null;
  const [all, h, m, half, h24, m24, endH, endM, noon] = single;
  if (h && (Number(h) > 12 || !Number(h))) return null;
  const start = noon
    ? 720
    : half
      ? hour24(Number(h), half) * 60 + Number(m ?? 0)
      : Number(h24) * 60 + Number(m24);
  const named = zoneName(zoneAfter.exec(text.slice(single.index + all.length))?.[1]);
  return {
    at: single.index,
    start,
    end: endH ? Number(endH) * 60 + Number(endM) : null,
    ...(named && { zone: named }),
  };
}

/** The subject as an event's name: "Re: Reminder: Glow pickleball" is "Glow pickleball". */
export function mailEventTitle(subject: string): string {
  return (
    readableText(subject)
      .replace(
        /^(?:\s*(?:re|fwd?|fw|invitation|updated invitation|reminder|invite|confirmed|confirmation)\s*:\s*)+/i,
        "",
      )
      .replace(/^you(?:['’]re| are) (?:invited to|going to|registered for)\s*:?\s*/i, "")
      .trim()
      .slice(0, 500) || "Event"
  );
}

export function detectMailEvent(input: {
  subject: string;
  bodyText: string;
  receivedAt: Date;
  timeZone: string;
}): DetectedMailEvent | null {
  const own = mailOwnText(input.bodyText).slice(0, SCANNED);
  const text = `${readableText(input.subject)}\n${own}`;
  const received = localDateAt(input.receivedAt, input.timeZone);
  const american = input.timeZone.startsWith("America/");
  const dates = [...text.matchAll(datePattern)].flatMap((match) => {
    const day = dayOf(match, received, american);
    return day ? [{ day, at: match.index, end: match.index + match[0].length, match }] : [];
  });
  const found: {
    startsAt: Date;
    endsAt: Date | null;
    zone: string;
    named: boolean;
    place?: string;
  }[] = [];
  for (const [i, date] of dates.entries()) {
    const following = dates[i + 1];
    // "Saturday, December 27" is one date; the fuller part that follows it is the one to read.
    if (date.match[14] && following && following.at - date.end <= 3) continue;
    const before = dates[i - 1]?.end ?? 0;
    const paired = dates[i - 1]?.match[14] && date.at - before <= 3;
    const from = paired ? (dates[i - 1]?.at ?? date.at) : date.at;
    const after = text.slice(date.end, Math.min(date.end + 60, following?.at ?? text.length));
    let clock = clockIn(after);
    if (clock && anotherTime.test(after.slice(0, clock.at))) clock = null;
    let anchor = from;
    if (!clock) {
      const start = Math.max(paired ? (dates[i - 2]?.end ?? 0) : before, from - 40);
      const lead = text.slice(start, from);
      // Only a time that belongs to this date: "7 PM on Saturday", not one from another sentence.
      const near = /[^.!?\n]*$/.exec(lead.replace(/\b([ap])\.m\./gi, "$1m "))?.[0] ?? "";
      clock = clockIn(near);
      if (clock) anchor = from - near.length + clock.at;
    }
    if (!clock) continue;
    const lead = text.slice(Math.max(0, anchor - 60), anchor);
    if (notAnEvent.test(lead)) continue;
    const address = addressUnder(text.slice(date.end));
    const zoneOf = clock.zone ?? address?.zone ?? input.timeZone;
    const startsAt = localDateTimeToUtc(date.day, clock.start, zoneOf);
    if (startsAt <= input.receivedAt) continue;
    if (startsAt.getTime() - input.receivedAt.getTime() > 400 * 86_400_000) continue;
    const overnight = clock.end !== null && clock.end <= clock.start ? 1 : 0;
    found.push({
      startsAt,
      endsAt:
        clock.end === null
          ? null
          : localDateTimeToUtc(addLocalDays(date.day, overnight), clock.end, zoneOf),
      zone: zoneOf,
      named: labelled.test(lead),
      ...(address && { place: address.place }),
    });
  }
  const days = new Set(
    found.map(({ startsAt, zone: at }) => localDateToIso(localDateAt(startsAt, at))),
  );
  // An email listing several days, such as a newsletter, is not about one event.
  const labels = found.filter((candidate) => candidate.named);
  const chosen = days.size === 1 ? (labels[0] ?? found[0]) : labels.length === 1 && labels[0];
  if (!chosen) return null;
  const ended =
    chosen.endsAt ??
    found.find((other) => +other.startsAt === +chosen.startsAt && other.endsAt)?.endsAt ??
    null;
  return {
    title: mailEventTitle(input.subject),
    startsAt: chosen.startsAt.toISOString(),
    endsAt: ended?.toISOString() ?? null,
    timezone: chosen.zone,
    location:
      place.exec(`\n${own}`)?.[1]?.trim() ?? chosen.place ?? meetingLink.exec(own)?.[0] ?? null,
  };
}
