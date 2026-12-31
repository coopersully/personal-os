import { hasBlockText, type NoteBlock, type NoteSummary, plainInline } from "@personal-os/domain";
import { shortDate } from "../../components/when";

const day = 24 * 60 * 60_000;
/** When a page last changed. A collection changes when a page inside it does. */
export const changedAt = ({ updatedAt, newest }: NoteSummary) =>
  newest && newest.updatedAt > updatedAt ? newest.updatedAt : updatedAt;

export const sortByChange = (pages: readonly NoteSummary[]) =>
  [...pages].sort((a, b) => changedAt(b).localeCompare(changedAt(a)));

/** Whole calendar days since then, where the person is. */
function daysSince(value: string, now: number) {
  const noon = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate(), 12).getTime();
  return Math.round((noon(new Date(now)) - noon(new Date(value))) / day);
}
function dayName(value: string, now: number) {
  const days = daysSince(value, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This past week";
  if (days < 30) return "This past month";
  const at = new Date(value);
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  return at.toLocaleDateString("en-US", {
    month: "long",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Pages under the day they last changed, in the order they came. */
export function byDay(pages: readonly NoteSummary[], now = Date.now()) {
  const groups: { title: string; pages: NoteSummary[] }[] = [];
  for (const page of pages) {
    const title = dayName(changedAt(page), now);
    const last = groups.at(-1);
    if (last?.title === title) last.pages.push(page);
    else groups.push({ title, pages: [page] });
  }
  return groups;
}

/** The time today and yesterday, and the date before that. */
export function changedLabel(page: NoteSummary, now = Date.now()) {
  const at = changedAt(page);
  return daysSince(at, now) < 2
    ? new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    : shortDate(at, now);
}

/** Splits groups into two columns of about the same height, each still newest first. */
export function columns<Group extends { pages: readonly unknown[] }>(groups: readonly Group[]) {
  const sides: [Group[], Group[]] = [[], []];
  const height = [0, 0];
  for (const group of groups) {
    const side = (height[0] as number) <= (height[1] as number) ? 0 : 1;
    sides[side].push(group);
    height[side] = (height[side] as number) + group.pages.length + 1;
  }
  return sides;
}

export const cut = (text: string, length: number) => {
  if (text.length <= length) return text;
  const short = text.slice(0, length - 1);
  const space = short.lastIndexOf(" ");
  return `${(space > length / 2 ? short.slice(0, space) : short).trimEnd()}…`;
};
const words = (block: NoteBlock) =>
  !hasBlockText(block) || block.type === "code" ? "" : plainInline(block.text).trim();

/** The line the person last wrote on, when this device remembers it and it still says something. */
export function stoppedAt(blocks: readonly NoteBlock[], at: string | null) {
  const block = at ? blocks.find(({ id }) => id === at) : undefined;
  return block ? cut(words(block), 70) : "";
}

/** The page's own lines as bars: how long each one is, and which are headings. */
export const sheetLines = (blocks: readonly NoteBlock[]) =>
  blocks
    .map((block) => ({ length: words(block).length, heading: block.type === "heading" }))
    .filter(({ length }) => length > 0)
    .slice(0, 9)
    .map(({ length, heading }) => ({ width: Math.min(1, 0.18 + length / 55), heading }));
