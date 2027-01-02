import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { useAuth } from "../features/auth/context";
import { useBrowserMailSearch } from "../features/mail/header-search";
import { usePrivateMailSearch } from "../features/mail/private-search";
import { useNoteSearch } from "../features/notes/search";
import { useTaskSearch } from "../features/tasks/data";
import type { Workspace } from "./current-workspace";

/**
 * The search a page does in its own list. Tasks and Accounts filter what they show, Mail and Notes
 * ask the server; `text` is undefined on every other page, which has nothing to filter.
 */
export function usePageSearch(path: string, workspace: Workspace | undefined, isSettings = false) {
  const { state: auth, session } = useAuth();
  const isFinanceAccounts = path === "/finances/accounts";
  const {
    accountSearch = "",
    mailSearch = "",
    q = "",
  } = useLocalSearchParams<{ accountSearch?: string; q?: string; mailSearch?: string }>();
  // The browser task list keeps its search in the address, so links and reloads restore it.
  const isTaskAddress = Platform.OS === "web" && (path === "/tasks" || path === "/reminders");
  // Mail lists resolve the same session-bound reference and search on the server.
  const isMail = !isSettings && workspace?.id === "mail";
  const browserMail = useBrowserMailSearch();
  const epoch = session.epoch?.();
  const privateSearch = usePrivateMailSearch(
    isMail ? auth.user?.id : undefined,
    epoch,
    browserMail?.scope,
  );
  const mailRoute = browserMail?.route ?? mailSearch;
  const mailText = isMail ? privateSearch.read(mailRoute) : "";
  const taskSearch = useTaskSearch();
  const noteSearch = useNoteSearch();
  const isNotes =
    !isSettings &&
    workspace?.id === "notes" &&
    path !== "/notes/page" &&
    !/^\/notes\/(?:trash|templates|progress)$/.test(path);
  // The address settles after each keystroke, so the field shows what was typed until it does.
  const address = isFinanceAccounts
    ? accountSearch
    : isTaskAddress
      ? q
      : isMail
        ? mailText
        : undefined;
  const [typed, setTyped] = useState<string>();
  useEffect(() => {
    setTyped((value) => (value === address ? undefined : value));
  }, [address]);
  // Planning the week, the agent's page and Decisions show no list to narrow.
  const isTasks =
    workspace?.id === "tasks" &&
    !["/tasks/plan", "/tasks/agent", "/tasks/chat", "/tasks/decisions", "/tasks/progress"].includes(
      path,
    );
  const change = (value: string) => {
    const type = () => {
      if (address !== undefined) setTyped(value === address ? undefined : value);
    };
    // An unsent reply can turn a Mail search down, so its field waits for the search to start.
    if (!isMail) type();
    if (isFinanceAccounts) router.setParams({ accountSearch: value });
    else if (isMail) {
      const save = () => {
        type();
        return privateSearch.save(value, privateSearch.accounts(mailRoute));
      };
      if (!browserMail) router.setParams({ mailSearch: save() });
      else
        browserMail.change(() => {
          if (session.epoch?.() !== epoch || privateSearch.read(mailRoute) === undefined)
            return undefined;
          return save();
        });
    } else if (isTaskAddress) router.setParams({ q: value || undefined });
    else if (isTasks) taskSearch.setSearch(value);
    else if (isNotes) noteSearch.change(value);
  };
  return {
    /** What the page's own search is about, in words. */
    noun: isFinanceAccounts
      ? "accounts"
      : isSettings
        ? "settings"
        : (workspace?.label ?? "all workspaces"),
    text:
      address !== undefined
        ? (typed ?? address)
        : isMail
          ? ""
          : isTasks
            ? taskSearch.search
            : isNotes
              ? noteSearch.text
              : undefined,
    /** A Mail reference from an earlier session can no longer be edited. */
    editable: !isMail || !browserMail || mailText !== undefined,
    change,
    /** Forgets what was typed but has not reached the address. */
    settle: () => setTyped(undefined),
    clearTasks: () => {
      taskSearch.setSearch("");
      noteSearch.change("");
    },
  };
}
