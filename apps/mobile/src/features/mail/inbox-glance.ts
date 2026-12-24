import {
  ACCOUNT_NOTICE_SUBJECT_PATTERN,
  isAutomatedSender,
  localDateAt,
  type MailGlance,
  type MailThreadSummary,
} from "@personal-os/domain";
import { decodeHTMLStrict } from "entities";
import { messageTime, senderInitial, senderName } from "./logic";

type Glance = Pick<MailGlance, "needsReply" | "counts" | "checkedAt">;

const words = ["One", "Two", "Three", "Four", "Five", "Six"];

/**
 * The inbox's one sentence. The glance names at most six conversations, so people are counted
 * only when it named every one of them; past that the sentence counts emails.
 */
export function inboxSentence({ needsReply, counts, checkedAt }: Glance) {
  if (!counts.needReply)
    // Before the first sync nothing is known, so nothing is claimed.
    return checkedAt ? "Nobody is waiting on you" : "Your mail is on its way";
  if (counts.needReply > needsReply.length)
    return `${counts.needReply} email${counts.needReply === 1 ? " needs" : "s need"} a reply`;
  const people = new Set(needsReply.map(({ from }) => from.address.trim().toLowerCase())).size;
  return people === 1 ? "One person needs you" : `${words[people - 1]} people need you`;
}

/** How wide one character is, as a share of the text size. Errs on the wide side. */
function advance(character: string) {
  if (/[ilj.,:;'’!|()[\]\sftrI]/.test(character)) return 0.36;
  if (/[mwMW@%&…—]/.test(character)) return 0.96;
  if (/[A-Z0-9]/.test(character)) return 0.7;
  return character.charCodeAt(0) < 0x250 ? 0.6 : 1.1;
}
const measure = (text: string) =>
  [...text].reduce((width, character) => width + advance(character), 0);

/**
 * Text broken into lines for the drawing, where nothing wraps or truncates by itself. Lines end
 * between words, and "…" follows the last whole word when there is more. Only a run too long for
 * a line of its own, such as Japanese, breaks inside. Widths are estimated, so the drawing clips
 * to the paper as well.
 */
export function wrapText(text: string, width: number, size: number, max: number) {
  const room = width / size;
  const pieces = text
    .trim()
    .split(/\s+/)
    .flatMap((word) => {
      if (measure(word) <= room) return [{ text: word, joined: false }];
      const parts: { text: string; joined: boolean }[] = [];
      for (const character of word) {
        const last = parts.at(-1);
        if (last && measure(last.text + character) <= room) last.text += character;
        else parts.push({ text: character, joined: !!last });
      }
      return parts;
    });
  const lines: string[] = [];
  let line = "";
  for (const [index, piece] of pieces.entries()) {
    const longer = line && !piece.joined ? `${line} ${piece.text}` : line + piece.text;
    const more = index < pieces.length - 1;
    if (measure(longer) <= room) {
      line = longer;
      if (more) continue;
      lines.push(line);
      break;
    }
    if (lines.length === max - 1) {
      // The mark takes the last word's place when it doesn't fit after it.
      while (measure(`${line}…`) > room && line.includes(" "))
        line = line.slice(0, line.lastIndexOf(" "));
      while (measure(`${line}…`) > room) line = [...line].slice(0, -1).join("");
      lines.push(`${line.replace(/[\s.,:;–—-]+$/, "")}…`);
      break;
    }
    lines.push(line);
    line = piece.text;
    if (!more) lines.push(line);
  }
  return lines.filter(Boolean);
}

export const subjectText = (subject: string) => decodeHTMLStrict(subject) || "No subject";

export type Letter = {
  initial: string;
  name: string;
  /** A long name is set smaller before it is shortened. */
  nameSize?: number;
  about: string;
  lines: string[];
};

/** What the open letter says: who wrote, since when, and about what. */
export function inboxLetter(need: MailGlance["needsReply"][number]): Letter {
  const name = senderName(need.from);
  const nameSize = measure(name) <= 160 / 17 ? 17 : 14;
  return {
    initial: senderInitial(need.from) ?? "",
    name: wrapText(name, 160, nameSize, 1)[0] ?? "",
    nameSize,
    about: `Since ${messageTime(need.waitingSince)}`,
    lines: wrapText(subjectText(need.subject), 200, 18, 3),
  };
}

/** "today", "1 day" or "4 days" since the person wrote, by the planning time zone's calendar. */
export function waitedFor(since: string, now: string, timeZone: string) {
  const day = (value: string) => {
    const date = localDateAt(new Date(value), timeZone);
    return Date.UTC(date.year, date.month - 1, date.day) / 86_400_000;
  };
  const days = day(now) - day(since);
  return days < 1 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

/**
 * Unread account notices among the loaded conversations: the same plain rule that keeps them
 * out of Filed. The newest two show; every one of them is still in the list below.
 */
export function accountNotices(rows: MailThreadSummary[]) {
  const notice = new RegExp(ACCOUNT_NOTICE_SUBJECT_PATTERN, "i");
  return rows
    .filter(
      ({ unread, from, subject }) =>
        unread && isAutomatedSender(from.address) && notice.test(subject),
    )
    .slice(0, 2);
}
