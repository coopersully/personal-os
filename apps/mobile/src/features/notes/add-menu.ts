import { type NoteRecordKind, noteRecordKindLabels } from "@personal-os/domain";
import type { IconName } from "../../components/icons";
import type { BlockShape } from "./editing";

/** Everything + and `/` can add, in the order people reach for it. */
export type AddChoice = {
  id: string;
  label: string;
  icon: IconName;
  /** How large the icon is drawn, so the three headings step down as they do on the page. */
  iconScale?: number;
  /** Other words people type for it. */
  words: string;
} & (
  | { shape: BlockShape }
  | { object: "divider" | "table" | "picture" | "newPage" }
  | { record: NoteRecordKind }
);
const shape = (id: BlockShape, label: string, icon: IconName, words = ""): AddChoice => ({
  id,
  label,
  icon,
  words,
  shape: id,
});
const record = (kind: NoteRecordKind, icon: IconName, words = ""): AddChoice => ({
  id: kind,
  label: noteRecordKindLabels[kind],
  icon,
  words,
  record: kind,
});

export const shapeChoices: readonly AddChoice[] = [
  shape("text", "Text", "paragraph", "plain paragraph"),
  shape("todo", "To-do", "check", "checkbox task list"),
  shape("bullet", "Bulleted list", "bulletList", "points"),
  shape("number", "Numbered list", "numberList", "ordered steps"),
  shape("heading1", "Large heading", "text", "h1 title"),
  { ...shape("heading2", "Heading", "text", "h2 section"), iconScale: 0.82 },
  { ...shape("heading3", "Small heading", "text", "h3"), iconScale: 0.66 },
  shape("toggle", "Folding section", "views", "toggle details collapse"),
  shape("quote", "Quote", "quote", "callout"),
  shape("code", "Code", "code", "html css javascript typescript run"),
];
export const objectChoices: readonly AddChoice[] = [
  { id: "newPage", label: "New page", icon: "note", words: "subpage inside", object: "newPage" },
  {
    id: "picture",
    label: "Picture",
    icon: "fileImage",
    words: "image photo",
    object: "picture",
  },
  { id: "table", label: "Table", icon: "grid", words: "columns rows", object: "table" },
  { id: "divider", label: "Divider", icon: "divider", words: "line rule", object: "divider" },
];
export const recordChoices: readonly AddChoice[] = [
  record("page", "note", "link existing"),
  record("task", "tasks", "reminder"),
  record("event", "calendar", "meeting"),
  record("project", "project"),
  record("goal", "target"),
  record("mail", "mail", "message"),
  record("account", "finances", "bank money"),
];
export const recordIcons = Object.fromEntries(
  recordChoices.flatMap((choice) => ("record" in choice ? [[choice.record, choice.icon]] : [])),
) as Record<NoteRecordKind, IconName>;

/** What `/` offers for the words typed after it. The name's own start comes first. */
export function findChoices(query: string): AddChoice[] {
  const term = query.trim().toLowerCase();
  const all = [...shapeChoices, ...objectChoices, ...recordChoices];
  if (!term) return all;
  const rank = ({ label, words }: AddChoice) =>
    label.toLowerCase().startsWith(term)
      ? 0
      : `${label} ${words}`
            .toLowerCase()
            .split(" ")
            .some((word) => word.startsWith(term))
        ? 1
        : 2;
  return all
    .map((choice) => ({ choice, rank: rank(choice) }))
    .filter((found) => found.rank < 2)
    .sort((a, b) => a.rank - b.rank)
    .map(({ choice }) => choice);
}
