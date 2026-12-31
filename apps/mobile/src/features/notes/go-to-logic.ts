import type { NoteSummary } from "@personal-os/domain";
import type { IconName } from "../../components/icons";

export type Command = {
  id: string;
  label: string;
  icon: IconName;
  /** Other words people type for it. */
  words?: string;
  /** Its keys, as they are drawn at the end of its row. */
  keys?: string;
  destructive?: boolean;
  run: () => void;
};
export type GoToRow =
  | { id: string; page: NoteSummary }
  | { id: string; command: Command }
  /** Nothing has exactly this name, so it can be begun. */
  | { id: "new"; title: string };
export type GoToGroup = { id: string; title: string; rows: GoToRow[] };

const rank = (term: string, { label, words = "" }: Command) => {
  const name = label.toLowerCase();
  if (name.startsWith(term)) return 0;
  const starts = `${name} ${words.toLowerCase()}`.split(" ");
  return term.split(" ").every((part) => starts.some((word) => word.startsWith(part))) ? 1 : 2;
};
export const findCommands = (typed: string, commands: readonly Command[]) => {
  const term = typed.trim().toLowerCase();
  if (!term) return [...commands];
  return commands
    .map((command) => ({ command, rank: rank(term, command) }))
    .filter((found) => found.rank < 2)
    .sort((a, b) => a.rank - b.rank)
    .map(({ command }) => command);
};

/**
 * What ⌘K shows: the pages opened last and what can be done here, or everything that matches the
 * words. A leading `>` asks for commands only.
 */
export function goToGroups(
  typed: string,
  pages: readonly NoteSummary[],
  commands: readonly Command[],
  /** Whether `pages` were found with these words, not with the ones before them. */
  ready = true,
): GoToGroup[] {
  const only = typed.trimStart().startsWith(">");
  const words = (only ? typed.trimStart().slice(1) : typed).trim();
  const found = findCommands(words, commands).map((command) => ({
    id: `command:${command.id}`,
    command,
  }));
  const named = pages.some(({ title }) => title.toLowerCase() === words.toLowerCase());
  const holds = ({ title }: NoteSummary) =>
    words
      .toLowerCase()
      .split(/\s+/)
      .every((word) => title.toLowerCase().includes(word));
  const groups: GoToGroup[] = [
    {
      id: "pages",
      title: words ? "Pages" : "Recent",
      rows: only
        ? []
        : (ready ? pages : pages.filter(holds)).map((page) => ({ id: page.id, page })),
    },
    { id: "commands", title: "Do", rows: found },
    {
      id: "new",
      title: "Not here yet",
      rows: words && ready && !only && !named ? [{ id: "new", title: words }] : [],
    },
  ];
  return groups.filter(({ rows }) => rows.length);
}
