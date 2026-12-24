import {
  ACCOUNT_NOTICE_SUBJECT_PATTERN,
  isAutomatedSender,
  localDateAt,
  type MailGlance,
  type MailThreadSummary,
} from "@personal-os/domain";
import { decodeHTMLStrict } from "entities";
import { messageTime, senderName } from "./logic";
import { decodeMailPreview } from "./message-content";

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
 * Text cut to a width in the drawing, where nothing wraps or truncates by itself. The width is
 * estimated, so the drawing clips to the paper as well.
 */
export function fitText(text: string, width: number, size: number) {
  const line = text.replace(/\s+/g, " ").trim();
  const room = width / size;
  if (measure(line) <= room) return line;
  let cut = "";
  let used = advance("…");
  for (const character of line) {
    used += advance(character);
    if (used > room) break;
    cut += character;
  }
  return `${cut.trimEnd()}…`;
}

/** Up to two lines, broken at a word, the second one cut to fit. */
export function letterLines(text: string, width: number, size: number) {
  const line = [...text.replace(/\s+/g, " ").trim()];
  const room = width / size;
  let end = 0;
  let used = 0;
  while (end < line.length && used + advance(line[end] as string) <= room)
    used += advance(line[end++] as string);
  if (end === line.length) return [line.join("")].filter(Boolean);
  // Break at the last space that fits. Text without one, such as Japanese, breaks anywhere.
  const space = line.lastIndexOf(" ", end);
  const cut = space > 0 ? space : end;
  return [line.slice(0, cut).join(""), fitText(line.slice(cut).join(""), width, size)];
}

export const subjectText = (subject: string) => decodeHTMLStrict(subject) || "No subject";

export type Letter = {
  initial: string;
  name: string;
  about: string;
  lines: string[];
};

/**
 * What the open letter says: the sender, subject and preview the conversation's own row shows.
 * Without a loaded row there is no preview, so the subject takes its place.
 */
export function inboxLetter(
  need: MailGlance["needsReply"][number],
  row?: Pick<MailThreadSummary, "snippet">,
): Letter {
  const name = senderName(need.from);
  const subject = subjectText(need.subject);
  const preview = row ? decodeMailPreview(row.snippet) : "";
  return {
    initial: name.match(/[\p{L}\p{N}]/u)?.[0]?.toLocaleUpperCase() ?? "",
    name: fitText(name, 104, 14),
    about: fitText(preview ? subject : `Since ${messageTime(need.waitingSince)}`, 104, 12),
    lines: letterLines(preview || subject, 138, 14),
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
