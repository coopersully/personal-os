import { usePathname } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { leavePage } from "../shell/leave-page";
import { pageCommands, usePageCommands } from "./commands";
import { useOpenToday } from "./days";
import { FindBar, findLabel } from "./find-bar";
import { GoTo } from "./go-to";
import type { Command } from "./go-to-logic";
import { newNote, openNotes } from "./open";
import { noteTitle, useNotes } from "./queries";
import { isApple, type KeyCommand, keyCommand } from "./shortcuts";
import { ShortcutsSheet } from "./shortcuts-sheet";
import { useStartFrom } from "./templates";

type Shown = "goTo" | "find" | "shortcuts" | null;
let ask: ((shown: Shown) => void) | null = null;
/** Opens ⌘K from a button. */
export const openGoTo = () => ask?.("goTo");

/**
 * The keys Notes answers to in a browser and on the Mac, and what they open. Drawn once beside the
 * workspace, and quiet while another workspace is on screen.
 */
export function NotesKeys() {
  const active = /^\/notes(?:\/|$)/.test(usePathname());
  return active ? <ActiveKeys /> : null;
}

function ActiveKeys() {
  const [shown, setShown] = useState<Shown>(null);
  const openToday = useOpenToday();
  const page = usePageCommands();
  const startFrom = useStartFrom();
  const templates = useNotes({ view: "templates", limit: 50 });
  useEffect(() => {
    ask = setShown;
    return () => {
      ask = null;
    };
  }, []);
  // A page that closes takes its find with it.
  const pageId = page?.id;
  useEffect(() => {
    if (!pageId) setShown((now) => (now === "find" ? null : now));
  }, [pageId]);
  const run = (command: KeyCommand) => {
    const onPage = pageCommands();
    switch (command) {
      case "new":
        return leavePage(() => newNote());
      case "today":
        return openToday();
      case "move":
        return onPage?.actions.find(({ id }) => id === "move")?.onPress();
      case "task":
        return onPage?.task();
      case "find":
        onPage?.leave();
        document.querySelector<HTMLElement>(`[aria-label="${findLabel}"]`)?.focus();
        return setShown("find");
      default:
        return setShown((now) => (now === command ? null : command));
    }
  };
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const command = keyCommand(event, isApple());
      if (!command) return;
      // Over selected words ⌘K makes a link, which is the line’s to do.
      const selected = document.getSelection();
      if (
        command === "goTo" &&
        selected?.type === "Range" &&
        event.target instanceof HTMLElement &&
        event.target.closest(".note-page")
      )
        return;
      // Away from a page these keys belong to the browser.
      if ((command === "find" || command === "move" || command === "task") && !pageCommands())
        return;
      // A sheet over the page has the keyboard.
      const dialog = document.querySelector('[role="dialog"], [aria-modal="true"]');
      if (dialog && command !== "goTo" && command !== "shortcuts") return;
      event.preventDefault();
      latest.current(command);
    };
    // A text field keeps its keys to itself, so they are read on the way down to it.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const made = templates.data?.pages;
  const commands = useMemo(
    (): Command[] => [
      { id: "new", label: "New page", icon: "add", keys: "⌘N", run: () => latest.current("new") },
      {
        id: "today",
        label: "Today’s page",
        icon: "calendar",
        words: "daily journal day",
        keys: "⌘D",
        run: () => latest.current("today"),
      },
      ...(pageId
        ? [
            {
              id: "find",
              label: "Find on this page",
              icon: "search" as const,
              keys: "⌘F",
              run: () => latest.current("find"),
            },
          ]
        : []),
      {
        id: "collection",
        label: "New collection",
        icon: "grid",
        words: "database table board",
        run: () => leavePage(() => newNote({ kind: "collection" })),
      },
      ...(made ?? []).map((template) => ({
        id: `template:${template.id}`,
        label: `New from ${noteTitle(template)}`,
        icon: "categoryLayers" as const,
        words: "template",
        run: () => void startFrom(template),
      })),
      { id: "recent", label: "Recent", icon: "clock", run: () => openNotes("") },
      {
        id: "collections",
        label: "Collections",
        icon: "grid",
        run: () => openNotes("collections"),
      },
      {
        id: "templates",
        label: "Templates",
        icon: "categoryLayers",
        run: () => openNotes("templates"),
      },
      {
        id: "import",
        label: "Import",
        icon: "inbox",
        words: "notion obsidian markdown zip bring",
        run: () => openNotes("import"),
      },
      { id: "trash", label: "Trash", icon: "trash", run: () => openNotes("trash") },
      {
        id: "shortcuts",
        label: "Shortcuts",
        icon: "keyboard",
        words: "keys help",
        keys: "⌘/",
        run: () => setShown("shortcuts"),
      },
    ],
    [pageId, made, startFrom],
  );
  const close = () => setShown(null);
  if (shown === "goTo") return <GoTo commands={commands} onClose={close} />;
  if (shown === "find") return <FindBar key={pageId} onClose={close} />;
  if (shown === "shortcuts") return <ShortcutsSheet onClose={close} />;
  return null;
}
