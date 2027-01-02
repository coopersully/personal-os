import {
  type MailDraft,
  type MailThreadSummary,
  mailFilingLabel,
  mailFilingSchema,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams, usePathname } from "expo-router";
import { useContext, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Text,
  View,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { BackLink } from "../../components/back-link";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { PageProblems } from "../../components/feedback-places";
import { Action, Actions } from "../../components/forms/form-rows";
import { GlassSurface } from "../../components/glass-surface";
import { type HeaderPage, useWorkspaceHeader } from "../../components/header-page";
import { Icon } from "../../components/icons";
import { dragDismissMode } from "../../components/keyboard-dismiss";
import { Arrive } from "../../components/motion";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { closeSummary, showSummary, usePageSummary } from "../../components/page-summary";
import { pictureOverlap } from "../../components/picture";
import { hasPictures, PictureTone, usePictureScroll } from "../../components/picture-screen";
import { type RowAction, RowActionButton } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { BehindSummary, SummaryOverlay } from "../../components/summary-overlay";
import { useWorkspaceListPadding } from "../../components/workspace-clearance";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { progressAction } from "../progress/data";
import { confirm } from "../tasks/ui";
import { accountName, canRestoreMailView, defaultMailSender } from "./account-identity";
import { MailAvailability } from "./availability";
import { adjacentThread } from "./browser-state";
import { MailComposer } from "./composer";
import { type ComposerGuard, guardConversationComposer } from "./composer-guard";
import {
  confirmMailRead,
  retryMailRead,
  useMail,
  useMailAccounts,
  useMailGlance,
  useMailListLook,
  useMailRevalidation,
  useMailThreadRead,
  useMailThreads,
  useMailUpkeep,
} from "./data";
import { newStart } from "./draft-logic";
import { InboxControls, MAIN_VIEW, updatesView, viewRules } from "./inbox-controls";
import { InboxCounts } from "./inbox-counts";
import { accountNotices, inboxSentence } from "./inbox-glance";
import { InboxHero, inboxPalette } from "./inbox-hero";
import { InboxSections } from "./inbox-sections";
import { StatusHistory, writtenTime } from "./inbox-status";
import { useMailKeyboard } from "./keyboard";
import { MailFilters, useMailLists } from "./list-controls";
import { MailLoading } from "./loading";
import {
  conversations,
  MAIL_SELECTION_LIMIT,
  type MailScope,
  mergeMailPages,
  scopeTarget,
  scopeTitle,
  senderName,
  snoozeTime,
  withMailChanges,
} from "./logic";
import { usePrivateMailSearch } from "./private-search";
import { type DraftStart, MailReader } from "./reader";
import { RecapSheet } from "./recap-sheet";
import { useKeepInInbox, useMailRuleSummary } from "./rules";
import {
  incompleteSearch,
  MailSearchFilters,
  searchAccounts,
  searchResultLabel,
  useBoundMailSearch,
} from "./search-filters";
import { SnoozeSheet } from "./snooze-sheet";
import { SwipeConversation } from "./swipe-conversation";
import { ThreadRow, threadRowInset } from "./thread-row";
import { type BulkAction, useMailTriage } from "./triage";

const filings = mailFilingSchema.options;
/** An update can also move to Main, which takes the star's place in the menu. */
const noRows: MailThreadSummary[] = [];
const holdOrder = ["keep", "star", "unread", "replyLater", "snooze", "unsnooze", "archive"];

/**
 * What the Overview page asks the Inbox page to open: everything, for a search, or one kind of
 * filed mail.
 */
const inboxViews = ["all", ...filings] as const;
/** The other pages in Mail's bar. Writing a message is not leaving the Inbox. */
const barPages = ["/mail/overview", "/mail/chat"];

/**
 * A mailbox's conversations with server search, paging and the reader. A long press on a row
 * starts a selection, whose bar acts on every selected conversation still listed.
 */
export function MailThreadList({
  scope,
  onBack,
  browser,
  localDrafts,
  grouped = false,
  above,
  below,
  outside,
}: {
  scope: MailScope;
  /** The Overview page: the groups, with no list of its own. */
  grouped?: boolean;
  /** What the Overview page shows over and under its groups. */
  above?: React.ReactNode;
  below?: React.ReactNode;
  /** The browser's Overview opens conversations and lists at their own address. */
  outside?: {
    open: (threadId: string) => void;
    inbox: (view: (typeof inboxViews)[number], text: string) => void;
    composeAction?: React.ReactNode;
  };
  localDrafts?: React.ReactNode;
  onBack?: () => void;
  browser?: {
    query: string;
    search?: (next: string, ids?: string[]) => void;
    pinned?: string[] | undefined;
    accountIds: string[];
    thread: MailThreadSummary | null;
    open: (id: string | null) => void;
    writing: boolean;
    compose: (open: boolean) => void;
    /** A reply the address asks for (`compose=reply`) in the open conversation. */
    replying?: boolean;
    reply?: (open: boolean) => void;
    sender?: string | undefined;
    /** The desktop split view: the list stays beside the reader. */
    split?: boolean;
    /** The floating new-message action the browser places over the list. */
    composeAction?: React.ReactNode;
    /** Moves the reader to another listed conversation without leaving the list. */
    step?: (id: string) => void;
  };
}) {
  const t = useTheme();
  const inset = useWorkspaceHeaderInset();
  const bottom = useWorkspaceListPadding();
  const {
    mailSearch = "",
    mailView,
    mailThread,
    mailDraft,
    notification,
    reply,
    summary,
  } = useLocalSearchParams<{
    mailSearch?: string;
    /** One of `inboxViews`, from the Overview page. */
    mailView?: string;
    mailThread?: string;
    /** A saved draft on `mailThread` to open for review (Siri's "Draft a reply to…"). */
    mailDraft?: string;
    notification?: string;
    /** Opens a reply to `mailThread` (the "Waiting on" widget's nudge). */
    reply?: string;
    summary?: string;
  }>();
  const controls = useContext(InboxControls);
  // The groups speak for every inbox and no search, so they have neither.
  const routeSearch = grouped ? "" : mailSearch;
  const { timeZone, owner, api, epoch } = useMail();
  const privateSearch = usePrivateMailSearch(browser ? undefined : owner, epoch);
  const nativeSearch = privateSearch.read(routeSearch);
  const expired = !browser && nativeSearch === undefined;
  const showLists = !!controls && !onBack;
  // On the phone the inbox's title, menus and filters scroll with its list.
  const phone = hasPictures && showLists;
  const { managed, lists } = useMailLists(showLists);
  const decisionThreads = new Set(
    managed.data?.decisions?.filter((d) => d.state === "open").map((d) => d.threadId),
  );
  // The groups are always Main's, whatever the list beside them shows.
  const chosen = grouped ? MAIN_VIEW : (controls?.chosen ?? "");
  const choose = (id: string) => controls?.choose(id);
  const visiting = useRef(false);
  const list = showLists ? lists.find((candidate) => candidate.id === chosen) : undefined;
  // Main applies the plain rules and Updates lists what they set aside. All shows both.
  const ruled = showLists && scope.kind === "inbox";
  const filing = filings.find((kind) => chosen === updatesView(kind));
  // A list that was removed leaves the whole inbox.
  const rules = ruled && !list ? (viewRules(chosen) ?? "all") : undefined;
  const filedView = rules === "filed";
  const everything = rules === "all";
  const accounts = useMailAccounts();
  const pinned = browser ? browser.pinned : privateSearch.accounts(routeSearch);
  const selectedIds = browser?.accountIds;
  // Check every saved inbox against the selection, then intersect the search with the folder.
  const selectedAccounts = searchAccounts(accounts.data ?? [], { kind: "inbox" }, selectedIds);
  const inScope = searchAccounts(selectedAccounts, scope, pinned);
  const accountIds = pinned ? inScope.map((row) => row.accountId) : selectedIds;
  const searchContext = JSON.stringify([owner, epoch, scopeTarget(scope), pinned ?? selectedIds]);
  const { text: searchText, unavailable } = useBoundMailSearch(
    inScope,
    browser?.query ?? nativeSearch ?? "",
    searchContext,
  );
  const missingInbox =
    (!!pinned && (accounts.isError || !canRestoreMailView(selectedAccounts, pinned, inScope))) ||
    accountIds?.some((id) => !accounts.data?.some((account) => account.accountId === id));
  // A mistyped account: filter suppresses the list query and its rows. It does not
  // change which inbox owns a conversation or a message already being written.
  const unavailableScope = expired || !!missingInbox;
  const emptyFilter = unavailableScope || unavailable;
  const { threads, query, searching } = useMailThreads(
    scope,
    searchText,
    accountIds,
    !emptyFilter,
    list?.id,
    rules,
    filedView ? filing : undefined,
  );
  const inbox = scope.kind === "inbox" && !browser?.accountIds.length;
  // The Inbox page reads it too, for what an open conversation says about needing the person.
  const wholeInbox = ruled && inbox && !pinned;
  const glance = useMailGlance(wholeInbox);
  const unseen = glance.isError && !glance.data;
  // The Overview page has these counts, and the iPhone has only that one.
  const ruleSummary = useMailRuleSummary(ruled && !phone && !grouped);
  const keepInInbox = useKeepInInbox();
  const [recapOpen, setRecapOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The two counts open as plain views that say what they hold, not as a typed search.
  const replyView =
    query === "reply:needed"
      ? "Needs a reply: open mail from people in the last 30 days"
      : query === "reply:waiting"
        ? "Waiting on others: you wrote last"
        : undefined;
  const partial = !!query && (accounts.isError || incompleteSearch(inScope, query));
  useMailRevalidation();
  const [nativeOpened, setNativeOpen] = useState<MailThreadSummary | null>(null);
  // The open conversation may be in no loaded page, so it follows each confirmed change itself.
  const triage = useMailTriage((after) =>
    setNativeOpen((current) => (current?.id === after.id ? after : current)),
  );
  const cache = useQueryClient();
  /** A reply a deep link asked for on the opened conversation, with its saved draft if any. */
  const [nativeReplying, setNativeReplying] = useState<{
    draft?: MailDraft;
    onStarted?: (outcome: DraftStart) => void;
  } | null>(null);
  /** The conversation open now, and a count of opens, so a late draft Retry can tell it moved. */
  const openedNow = useRef<{ id: string | null; generation: number }>({ id: null, generation: 0 });
  const readThread = useMailThreadRead();
  const reader = useRef(readThread);
  reader.current = readThread;
  const listDrafts = useRef(() => api.listMailDrafts());
  listDrafts.current = () => api.listMailDrafts();
  useEffect(() => {
    if (!showLists || !notification || !mailThread || emptyFilter) return;
    let active = true;
    // A draft that no longer exists, or was sent before the link opened, opens the conversation
    // alone; a lookup that failed is reported with a retry instead of read as "no draft".
    const lookup = async (draftId: string) =>
      (await listDrafts.current()).find(
        (d) =>
          d.id === draftId && d.threadId === mailThread && d.sendStatus !== "sent" && !d.sentAt,
      );
    void Promise.all([
      reader.current(mailThread),
      mailDraft
        ? lookup(mailDraft).then(
            (draft) => ({ draft }),
            () => "failed" as const,
          )
        : { draft: undefined },
    ]).then(([thread, found]) => {
      if (!active) return;
      openedNow.current = { id: thread?.id ?? null, generation: openedNow.current.generation + 1 };
      const generation = openedNow.current.generation;
      setNativeOpen(thread);
      const draft = found === "failed" ? undefined : found.draft;
      setNativeReplying(draft ? { draft } : reply ? {} : null);
      router.setParams({ notification: "", mailThread: "", mailDraft: "", reply: "" });
      if (found !== "failed" || !thread || !mailDraft) return;
      const id = "mail-draft-link";
      const failed = () =>
        actionToast("Couldn’t open the draft.").error({
          id,
          action: { label: "Retry", onClick: () => void retry() },
        });
      // The retry belongs to the conversation the link opened, and only while it stays open.
      const stillOpen = () =>
        openedNow.current.id === mailThread && openedNow.current.generation === generation;
      const retry = async () => {
        if (!stillOpen()) return dismissToast(id);
        actionToast("Opening the draft…").loading({ id });
        let again: MailDraft | undefined;
        try {
          again = await lookup(mailDraft);
        } catch {
          return stillOpen() ? failed() : dismissToast(id);
        }
        if (!stillOpen()) return dismissToast(id);
        if (!again) return actionToast("That draft was sent or deleted.").error({ id });
        // Success is reported only once the reader has started the draft's composer.
        setNativeReplying({
          draft: again,
          onStarted: (outcome) => {
            if (outcome === "opened") actionToast("Draft opened").success({ id });
            else if (outcome === "kept") actionToast("Kept the reply you’re writing.").info({ id });
            else failed();
          },
        });
      };
      failed();
    });
    return () => {
      active = false;
    };
  }, [mailDraft, mailThread, notification, reply, showLists, emptyFilter]);
  const [nativeWriting, setNativeWriting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // What a snooze sheet is choosing a time for: one conversation, or the selection.
  const [snoozing, setSnoozing] = useState<MailThreadSummary | "selection" | null>(null);
  const [later, setLater] = useState(false);
  const sender = unavailableScope
    ? undefined
    : browser
      ? browser.sender
      : defaultMailSender(inScope);
  const inSelectedInbox = (thread: MailThreadSummary) =>
    !accountIds?.length || accountIds.includes(thread.accountId);
  const current = browser ? browser.thread : nativeOpened;
  const opened = current && inSelectedInbox(current) ? current : null;
  const writing = browser ? browser.writing : nativeWriting;
  const setWriting = browser?.compose ?? setNativeWriting;
  /** The latest tap wins over a conversation that is still being read. */
  const lastOpen = useRef(0);
  const setOpen = (thread: MailThreadSummary | null) => {
    lastOpen.current++;
    if (browser) return browser.open(thread?.id ?? null);
    openedNow.current = { id: thread?.id ?? null, generation: openedNow.current.generation + 1 };
    // A reply a deep link asked for belongs to the conversation it opened.
    setNativeReplying(null);
    setNativeOpen(thread);
  };
  const snoozed =
    scope.kind === "snoozed" || (scope.kind === "mailbox" && scope.filter === "snoozed");
  const rows = emptyFilter
    ? []
    : withMailChanges(
        mergeMailPages(threads.data?.pages),
        triage.changes,
        scopeTarget(scope),
        everything,
      ).filter(inSelectedInbox);
  // The reader follows the listed conversation, so its actions act on the current state.
  const open =
    unavailableScope || !opened ? null : (rows.find((thread) => thread.id === opened.id) ?? opened);
  // Reading a conversation can take it off the list it was opened from, such as Unread. Its place
  // is kept, so next and previous still mean the conversations that were beside it.
  const listing = rows.map((thread) => thread.id);
  const placed = useRef(listing);
  if (open && listing.includes(open.id)) placed.current = listing;
  const around = (id: string | undefined) =>
    !id || listing.includes(id) || !placed.current.includes(id)
      ? listing
      : placed.current.filter((other) => other === id || listing.includes(other));
  const title = scopeTitle(scope);
  const split = !!browser?.split;
  const look = useMailListLook();
  // A new message takes the reader's place, beside the list or over it.
  const composing = !!browser && writing;
  // Opening a conversation or leaving Mail in the browser asks the new message first.
  const releaseWriting = useRef<(() => void) | null>(null);
  const guardWriting = (guard: ComposerGuard | null) => {
    releaseWriting.current?.();
    releaseWriting.current = guard && guardConversationComposer(guard);
  };
  const covered = !!browser && !split && (!!open || composing);
  // The selection is what is still listed: a conversation that left the list left it too.
  const picked = rows.filter((thread) => selected.includes(thread.id));
  const [selectMode, setSelectMode] = useState(false);
  const selecting = selectMode || picked.length > 0;
  const replyLater = (thread: MailThreadSummary) => {
    if (snoozed || triage.pending || triage.changes.has(thread.id)) return false;
    setLater(true);
    setSnoozing(thread);
    return true;
  };
  useMailKeyboard(!!browser, (command) => {
    if (!browser || writing || snoozing || selecting || filtersOpen) return false;
    if (command === "replyLater") return !!open && !browser.replying && replyLater(open);
    if (command === "close") {
      if (!open) return false;
      setOpen(null);
      return true;
    }
    const next = adjacentThread(around(open?.id), open?.id, command === "next" ? 1 : -1);
    if (!next || next === open?.id) return false;
    if (open && browser.step) browser.step(next);
    else browser.open(next);
    return true;
  });
  const latestStatus = managed.data?.latestStatus ?? null;
  const statusAvailable = showLists && !grouped && !selecting && (!opened || split);
  const hosts = useMailUpkeep();
  const installed = hosts.data?.schedules.some((s) => s.state === "active");
  const listed = useRef<FlatList<MailThreadSummary>>(null);
  /** How far the list is scrolled, and how much room is above its first row. */
  const place = useRef({ offset: 0, above: 0 });
  const toTop = (animated: boolean) => {
    place.current.offset = 0;
    listed.current?.scrollToOffset({ offset: 0, animated });
  };
  const unconnected = scope.kind === "inbox" && accounts.data?.length === 0;
  /** The plain Inbox opens with the drawing. A search, a list or a failed read has a title only. */
  const pictured =
    showLists &&
    !grouped &&
    inbox &&
    !query &&
    everything &&
    !emptyFilter &&
    !unconnected &&
    !unseen &&
    glance.data?.accounts.length !== 0;
  /** The list's own controls scroll with it. Without a drawing the browser keeps them above it. */
  const flowing = phone || pictured || grouped;
  const [pane, setPane] = useState(0);
  const connections = useConnectionProblems("mail");
  // Without an agent the drawing and the counts are the summary, once a day while someone waits.
  const overlay = usePageSummary({
    page: "mail",
    owner,
    id: installed ? latestStatus?.writtenAt : new Date().toDateString(),
    ready:
      statusAvailable &&
      // The summary would lie over the alert.
      !connections.problems.length &&
      inbox &&
      !query &&
      everything &&
      !emptyFilter &&
      !!managed.data &&
      !!hosts.data &&
      !!glance.data &&
      (installed || glance.data.counts.needReply > 0),
    atTop: () => place.current.offset <= 8,
  });
  // A search typed over it needs the page.
  const statusOpen = overlay.open && statusAvailable && pictured && !connections.problems.length;
  /** What an agent wrote about the inbox, if one has. */
  const written = (installed && latestStatus) || undefined;
  const need = glance.data?.counts.needReply ? glance.data.needsReply[0] : undefined;
  const [historyOpen, setHistoryOpen] = useState(false);
  const openStatus = () => {
    if (!everything) choose("all");
    toTop(false);
    overlay.show();
  };
  const topInset = showLists && !phone ? 0 : inset;
  const selectable = rows.slice(0, MAIL_SELECTION_LIMIT).map((thread) => thread.id);
  // The selection holds still while its action runs: what that action could not confirm is
  // handed back as the selection, and a change made meanwhile would be lost under it.
  const toggle = (id: string) =>
    !triage.pending &&
    setSelected(() => {
      const live = picked.map((thread) => thread.id);
      if (live.includes(id)) return live.filter((other) => other !== id);
      return live.length < MAIL_SELECTION_LIMIT ? [...live, id] : live;
    });
  // Renames and sync progress do not change a list. A different inbox or search does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only on list identity changes.
  useEffect(() => {
    setSelected([]);
    setSelectMode(false);
    setSnoozing(null);
    setLater(false);
    // Filters that scroll away with the list bring a new list to its top.
    if (flowing) toTop(false);
  }, [query, searchContext, chosen, emptyFilter]);
  const perform = (action: BulkAction, until?: Date) =>
    triage.bulk(action, picked, setSelected, until);
  // How many selected conversations an action would change; its control names that number.
  const able = (action: Exclude<BulkAction, "snooze">) =>
    picked.filter((thread) => triage.allows(action, thread)).length;
  const actions = (thread: MailThreadSummary, onLeave?: () => void) => [
    ...(filedView
      ? [
          {
            id: "keep",
            label: "Move to Main",
            icon: "inbox" as const,
            onPress: () => {
              onLeave?.();
              void keepInInbox(thread);
            },
          },
        ]
      : []),
    ...triage.actions(thread, {
      onLeave,
      scope,
      onSnooze: () => setSnoozing(thread),
      ...(!snoozed ? { onReplyLater: () => replyLater(thread) } : {}),
    }),
  ];
  /** What a finger does: the row's own actions, with a question before one that has no Undo. */
  const gestures = (thread: MailThreadSummary) =>
    actions(thread).map((action) =>
      action.id === "archive" && thread.provider !== "google"
        ? {
            ...action,
            onPress: () =>
              confirm(
                "Archive this conversation?",
                "nohmi can’t bring it back from the iCloud archive. You can move it back in Apple Mail.",
                action.onPress,
              ),
          }
        : action,
    );
  /** The menu of a held conversation, with the one used most first. */
  const hold = (thread: MailThreadSummary): RowAction[] => {
    const offered = gestures(thread);
    const filed = offered.some((action) => action.id === "keep");
    return [
      ...holdOrder.flatMap((id) =>
        id === "star" && filed ? [] : (offered.find((action) => action.id === id) ?? []),
      ),
      ...(!grouped
        ? [
            {
              id: "select",
              label: "Select",
              icon: "check" as const,
              disabled: triage.pending,
              onPress: () => toggle(thread.id),
            },
          ]
        : []),
    ];
  };
  const sheet = snoozing && (
    <SnoozeSheet
      count={snoozing === "selection" ? picked.length : 1}
      replyLater={later}
      close={() => {
        setLater(false);
        setSnoozing(null);
      }}
      choose={(until) => {
        setLater(false);
        setSnoozing(null);
        if (snoozing === "selection") perform("snooze", until);
        else triage.snooze(snoozing, until, () => setOpen(null), later ? "replyLater" : "snooze");
      }}
    />
  );
  const sky = usePictureScroll();
  const [pictureBottom, setPictureBottom] = useState(0);
  // A late read or a triaged row can resize the page above the rows while it is off screen.
  // Scroll by the difference, so the rows stay under the finger. A search holds its rows natively.
  const placeRows = (height: number) => {
    const was = place.current;
    const above = height + (pictured ? 0 : inset);
    const moved =
      !query && was.offset > 0 && above !== was.above && was.offset >= was.above - inset;
    const offset = moved ? Math.max(0, was.offset + above - was.above) : was.offset;
    place.current = { offset, above };
    if (moved) listed.current?.scrollToOffset({ offset, animated: false });
  };
  const firstPage = new Set(threads.data?.pages[0]?.map(({ id }) => id));
  const newest = rows.filter((row) => firstPage.has(row.id));
  const openThread = (id: string, { orClose = false, reply = false } = {}) => {
    if (outside) return outside.open(id);
    const start = (thread: MailThreadSummary | null) => {
      setOpen(thread);
      if (thread && reply) setNativeReplying({});
    };
    const row = rows.find((thread) => thread.id === id);
    if (row) return start(row);
    const request = ++lastOpen.current;
    void readThread(id).then((thread) => {
      if ((thread || orClose) && request === lastOpen.current) start(thread);
    });
  };
  /** Done with one conversation, on to the next in the group it is listed in, or back to the list. */
  const leaveFor = (id: string) => {
    const groups = [
      ...[glance.data?.needsReply, glance.data?.waitingOn].map(
        (group) => group?.map(({ threadId }) => threadId) ?? [],
      ),
      accountNotices(newest).map((notice) => notice.id),
    ];
    // The Overview page has no rows of its own to move on to.
    const ids = grouped ? (groups.find((group) => group.includes(id)) ?? []) : around(id);
    const next = ids[ids.indexOf(id) + 1];
    if (!next || !ids.includes(id)) return setOpen(null);
    if (browser) return browser.step ? browser.step(next) : browser.open(next);
    openThread(next, { orClose: true });
  };
  const refresh = usePageRefresh(undefined, () =>
    Promise.all([
      ...(!emptyFilter ? [confirmMailRead(threads.refetch())] : []),
      confirmMailRead(accounts.refetch()),
      ...(showLists ? [confirmMailRead(managed.refetch())] : []),
      ...(statusAvailable ? [confirmMailRead(hosts.refetch())] : []),
      ...(wholeInbox ? [confirmMailRead(glance.refetch())] : []),
      ...(scope.kind === "drafts" && !emptyFilter
        ? [
            cache.refetchQueries(
              { queryKey: ["mail", owner, "drafts"], exact: true, type: "active" },
              { throwOnError: true },
            ),
          ]
        : []),
    ]),
  );
  /** Everything that belongs in a list opens on the Inbox page, across every inbox. */
  const openInbox = (view: (typeof inboxViews)[number], reference = "") => {
    if (outside) return outside.inbox(view, privateSearch.read(reference) ?? "");
    router.navigate({
      pathname: "/mail",
      params: { mailView: view, ...(reference ? { mailSearch: reference } : {}) },
    });
  };
  // Typing in the header's search on the Overview page carries on in the list.
  const strayed = grouped ? mailSearch : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new search moves the person.
  useEffect(() => {
    if (!strayed) return;
    router.setParams({ mailSearch: "" });
    openInbox("all", strayed);
  }, [strayed]);
  const asked = ruled && !grouped ? inboxViews.find((view) => view === mailView) : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: each request is answered once.
  useEffect(() => {
    if (!asked) return;
    choose(asked === "all" ? "all" : updatesView(asked));
    visiting.current = asked !== "all";
    router.setParams({ mailView: "" });
  }, [asked]);
  // The kind of update opened from Overview is for one visit; a list picked here is kept.
  const elsewhere = barPages.includes(usePathname());
  // biome-ignore lint/correctness/useExhaustiveDependencies: only leaving the page ends a visit.
  useEffect(() => {
    if (!elsewhere || !visiting.current) return;
    visiting.current = false;
    choose("all");
  }, [elsewhere]);
  const runSearch = (next: string, ids?: string[]) =>
    browser
      ? browser.search?.(next, ids)
      : router.setParams({ mailSearch: privateSearch.save(next, ids) });
  const link = (label: string, onPress: () => void) => (
    <SettingsAccentProvider workspace="mail">
      <View style={{ alignItems: "center" }}>
        <Action label={label} onPress={onPress} />
      </View>
    </SettingsAccentProvider>
  );
  const tools: RowAction[] = [
    {
      id: "all",
      label: "Select all",
      icon: "tasks",
      disabled: !selectable.some((id) => !selected.includes(id)),
      onPress: () => setSelected(selectable),
    },
    {
      id: "read",
      label: `Mark ${conversations(able("read"))} as read`,
      icon: "mail",
      disabled: !able("read"),
      onPress: () => perform("read"),
    },
    {
      id: "unread",
      label: `Mark ${conversations(able("unread"))} as unread`,
      icon: "inbox",
      disabled: !able("unread"),
      onPress: () => perform("unread"),
    },
    {
      id: "archive",
      label: `Archive ${conversations(picked.length)}`,
      icon: "archive",
      disabled: !picked.length || able("archive") !== picked.length,
      onPress: () => perform("archive"),
    },
    {
      id: "snooze",
      label: snoozed ? "End snooze" : "Snooze selection",
      icon: "clock",
      disabled: !picked.length,
      onPress: () => (snoozed ? perform("unsnooze") : setSnoozing("selection")),
    },
    {
      id: "cancel",
      label: "Cancel selection",
      icon: "cancel",
      onPress: () => {
        setSelected([]);
        setSelectMode(false);
      },
    },
  ];
  /** The "…" of the Inbox page: in the header on the phone, on the drawing or beside the filters elsewhere. */
  const menu: RowAction[] = [
    ...(wholeInbox && !query && !unseen ? [showSummary({ show: openStatus }, !glance.data)] : []),
    ...(hosts.data && !installed
      ? [
          {
            id: "agent",
            label: "Add an agent",
            icon: "agent" as const,
            onPress: () => router.push("/mail/managed?view=automation"),
          },
        ]
      : []),
    {
      id: "select",
      label: "Select messages",
      short: "Select",
      icon: "check",
      onPress: () => setSelectMode(true),
    },
    // A search shows its filters beside the results; without one they wait in this menu.
    ...(!query && scope.kind !== "drafts"
      ? [
          {
            id: "filters",
            label: "Search filters",
            short: "Filter",
            icon: "search" as const,
            onPress: () => setFiltersOpen(true),
          },
        ]
      : []),
    progressAction("mail"),
  ];
  const options = showLists && !phone && !selecting && (
    <RowActions
      label="Inbox options"
      placement="header"
      color={pictured ? inboxPalette(glance.data).ink : undefined}
      actions={[
        ...menu,
        {
          id: "settings",
          label: inOwnApp("mail", "Settings", "Mail settings"),
          icon: "settings",
          onPress: () => router.push("/settings/mail"),
        },
      ]}
    />
  );
  const heading = (
    <View
      style={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
      }}
    >
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={{ color: t.ink, fontSize: 28, fontWeight: "700", flex: 1 }}
      >
        {title}
      </Text>
      {searching && <ActivityIndicator accessibilityLabel="Searching mail" />}
      {!controls && sender && (
        <SettingsAccentProvider workspace="mail">
          <Action label="New message" onPress={() => setWriting(true)} />
        </SettingsAccentProvider>
      )}
    </View>
  );
  const counts = ruled && !grouped && !list && !filedView && !query && ruleSummary.data && (
    <InboxCounts summary={ruleSummary.data} search={runSearch} recap={() => setRecapOpen(true)} />
  );
  const filters = (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <MailFilters
          onChoose={() => {
            visiting.current = false;
            setSelected([]);
          }}
        />
      </View>
      {searching && <ActivityIndicator accessibilityLabel="Searching mail" />}
      {!pictured && options}
    </View>
  );
  const phoneTitle = filedView
    ? filing
      ? mailFilingLabel[filing]
      : "Updates"
    : (list?.title ?? (rules === "sorted" ? "Main" : title));
  /** Above the rows: the phone's own controls for this list, or the Overview page. */
  const head = grouped ? (
    <View style={{ gap: spacing.xl }}>
      {/* The browser's own header already says it. */}
      {phone && <PageTitle title="Overview" />}
      {above}
      {glance.isPending ? (
        <MailLoading kind="inbox" label="Checking your mail" />
      ) : unseen || unconnected || !glance.data.accounts.length ? (
        <OverviewNotice connect={!unseen} retry={() => glance.refetch()} />
      ) : (
        <>
          {!glance.data.counts.needReply && (
            <Text style={{ color: t.secondary, fontSize: 15 }}>{inboxSentence(glance.data)}</Text>
          )}
          <InboxSections
            glance={glance.data}
            newest={newest}
            open={openThread}
            hold={hold}
            search={(next) => openInbox("all", privateSearch.save(next))}
            filed={openInbox}
            recap={() => setRecapOpen(true)}
          />
        </>
      )}
      {below}
    </View>
  ) : phone ? (
    <View>
      {!pictured && <PageTitle title={phoneTitle} />}
      {filters}
    </View>
  ) : null;
  /** The browser's and the Mac's "…" and X, in one place on the drawing. */
  const corner = { position: "absolute", top: 12, right: spacing.sm, zIndex: 3 } as const;
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas, flexDirection: split ? "row" : "column" }}>
      {filtersOpen && (
        <MailSearchFilters
          key={JSON.stringify([searchContext, searchText])}
          query={searchText}
          timeZone={timeZone}
          accounts={inScope}
          viewAccounts={selectedAccounts}
          stale={accounts.isError}
          pinned={pinned}
          close={() => setFiltersOpen(false)}
          apply={(next, ids) => {
            setFiltersOpen(false);
            runSearch(next, ids);
          }}
        />
      )}
      <View
        style={
          split
            ? { width: `${look.width}%`, minWidth: 320, maxWidth: "60%" }
            : covered
              ? { display: "none" }
              : { flex: 1 }
        }
      >
        {phone && (
          <>
            <PictureTone
              palette={pictured && !selecting ? inboxPalette(glance.data) : null}
              scroll={sky}
            />
            {inbox && !grouped && !selecting && !open && (
              <InboxHeader page={{ menu, ...(statusOpen && { close: closeSummary(overlay) }) }} />
            )}
          </>
        )}
        <BehindSummary covered={statusOpen}>
          {showLists && !covered && (!flowing || selecting) && (
            <View
              style={{
                paddingTop: inset,
                paddingHorizontal: spacing.page,
                // Over a list with its own controls, not above it, so selecting moves nothing.
                ...(flowing && {
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  zIndex: 1,
                  paddingBottom: spacing.sm,
                  backgroundColor: t.canvas,
                }),
              }}
            >
              {selecting ? (
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ color: t.ink, flexShrink: 1 }}>{picked.length} selected</Text>
                  <GlassSurface
                    style={{ flexDirection: "row", borderRadius: 22, overflow: "hidden" }}
                  >
                    {tools.map((action) => (
                      <RowActionButton
                        key={action.id}
                        placement="header"
                        action={{ ...action, disabled: triage.pending || !!action.disabled }}
                      />
                    ))}
                  </GlassSurface>
                </View>
              ) : (
                filters
              )}
            </View>
          )}
          <FlatList
            ref={listed}
            {...(showLists && {
              scrollEventThrottle: 16,
              onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
                place.current.offset = event.nativeEvent.contentOffset.y;
                sky.onScroll(event);
              },
              // The rows are out of sight behind the summary, so they hold still.
              scrollEnabled: !statusOpen,
            })}
            style={covered ? { display: "none" } : undefined}
            data={grouped ? noRows : rows}
            {...(query ? { maintainVisibleContentPosition: { minIndexForVisible: 1 } } : {})}
            keyExtractor={(thread) => thread.id}
            contentInsetAdjustmentBehavior="never"
            scrollIndicatorInsets={{ top: topInset }}
            contentContainerStyle={{
              paddingTop: pictured ? 0 : topInset + (phone ? 0 : spacing.sm),
              paddingBottom: bottom,
              flexGrow: 1,
              ...(grouped && { width: "100%", maxWidth: 620, alignSelf: "center" }),
            }}
            keyboardDismissMode={dragDismissMode()}
            keyboardShouldPersistTaps="handled"
            refreshControl={<PageRefreshIndicator refresh={refresh} offset={topInset} />}
            ListHeaderComponent={
              <ListHead
                drawing={
                  pictured && (
                    <View
                      onLayout={(event) => {
                        sky.onLayout(event);
                        setPictureBottom(event.nativeEvent.layout.height);
                        setPane(event.nativeEvent.layout.width);
                      }}
                    >
                      <InboxHero
                        glance={glance.data}
                        inset={inset}
                        pane={phone ? undefined : pane}
                        open={openThread}
                      />
                      {options && !statusOpen && <View style={corner}>{options}</View>}
                      <PageRefreshMark refreshing={refresh.refreshing} top={inset} />
                    </View>
                  )
                }
                {...(phone && { onHeight: placeRows })}
                resting={flowing && selecting}
              >
                {!pictured && (
                  <PageRefreshMark refreshing={refresh.refreshing} top={phone ? 0 : -spacing.sm} />
                )}
                {/* Mail that isn't arriving matters more than anything that did. */}
                <ConnectionAlert workspace="mail" after={spacing.md} />
                {head}
                {!phone && pictured && filters}
                {onBack && (
                  <BackLink
                    label="Mailboxes"
                    accessibilityLabel="Back to mailboxes"
                    onPress={onBack}
                  />
                )}
                {/* In the browser the workspace header names the mailbox and holds search. */}
                {!showLists && !browser && heading}
                {!phone && counts}
                <MailAvailability
                  accounts={inScope}
                  broken={connections.known ? connections.problems : undefined}
                />
                {!emptyFilter && !list && localDrafts}
                {scope.kind === "mailbox" && (
                  <Text style={{ color: t.secondary, fontSize: 13, marginTop: spacing.xs }}>
                    {scope.account}
                  </Text>
                )}
                {(phone || !selecting) && scope.kind !== "drafts" && (!!query || !showLists) && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    {!!query && !emptyFilter && (
                      <Text style={{ color: t.secondary, fontSize: 13, flex: 1 }}>
                        {replyView ?? `Results for “${searchResultLabel(inScope, query)}”`}
                      </Text>
                    )}
                    <SettingsAccentProvider workspace="mail">
                      {replyView ? (
                        <Action label="Show all" onPress={() => runSearch("")} />
                      ) : (
                        <Action label="Search filters" onPress={() => setFiltersOpen(true)} />
                      )}
                    </SettingsAccentProvider>
                  </View>
                )}
                {!!pinned && (
                  <SettingsAccentProvider workspace="mail">
                    {!missingInbox && (
                      <Text style={{ color: t.secondary }}>
                        Saved inboxes ·{" "}
                        {inScope
                          .map((account) => accountName(accounts.data ?? [], account))
                          .join(", ")}
                      </Text>
                    )}
                    <Action
                      label="Leave saved view"
                      onPress={() =>
                        browser ? browser.search?.("") : router.setParams({ mailSearch: "" })
                      }
                    />
                  </SettingsAccentProvider>
                )}
                {partial && rows.length > 0 && !searching && (
                  <Text style={{ color: t.secondary, fontSize: 13 }}>
                    Results cover synced mail only.
                  </Text>
                )}
                {selecting && !showLists && (
                  <SettingsAccentProvider workspace="mail">
                    <Actions inset={false} start>
                      <Text style={{ color: t.ink }}>{picked.length} selected</Text>
                      <Action
                        label="Cancel"
                        disabled={triage.pending}
                        onPress={() => setSelected([])}
                      />
                      {selectable.some((id) => !selected.includes(id)) && (
                        <Action
                          label="Select all"
                          disabled={triage.pending}
                          onPress={() => setSelected(selectable)}
                        />
                      )}
                      {able("read") > 0 && (
                        <Action
                          label="Mark as read"
                          accessibilityLabel={`Mark ${conversations(able("read"))} as read`}
                          disabled={triage.pending}
                          onPress={() => perform("read")}
                        />
                      )}
                      {able("unread") > 0 && (
                        <Action
                          label="Mark as unread"
                          accessibilityLabel={`Mark ${conversations(able("unread"))} as unread`}
                          disabled={triage.pending}
                          onPress={() => perform("unread")}
                        />
                      )}
                      {able("archive") === picked.length && (
                        <Action
                          label="Archive"
                          accessibilityLabel={`Archive ${conversations(picked.length)}`}
                          disabled={triage.pending}
                          onPress={() => perform("archive")}
                        />
                      )}
                      {snoozed ? (
                        <Action
                          label="End snooze"
                          accessibilityLabel={`End the snooze on ${conversations(picked.length)}`}
                          disabled={triage.pending}
                          onPress={() => perform("unsnooze")}
                        />
                      ) : (
                        <Action
                          label="Snooze"
                          accessibilityLabel={`Snooze ${conversations(picked.length)}`}
                          disabled={triage.pending}
                          onPress={() => setSnoozing("selection")}
                        />
                      )}
                    </Actions>
                  </SettingsAccentProvider>
                )}
              </ListHead>
            }
            renderItem={({ item }) => {
              const rowActions = actions(item);
              return (
                <Arrive>
                  <SwipeConversation
                    swipe={controls?.swipe}
                    actions={gestures(item)}
                    selecting={selecting}
                  >
                    <ThreadRow
                      thread={item}
                      size={look.size}
                      decision={decisionThreads.has(item.id)}
                      wake={
                        snoozed && item.snoozedUntil
                          ? snoozeTime(new Date(item.snoozedUntil), new Date(), timeZone)
                          : undefined
                      }
                      actions={rowActions}
                      selecting={selecting}
                      marked={selected.includes(item.id)}
                      active={split && open?.id === item.id}
                      onSelect={() => toggle(item.id)}
                      hold={hold(item)}
                      onOpen={() => setOpen(item)}
                    />
                  </SwipeConversation>
                </Arrive>
              );
            }}
            // The phone keeps the platform's seams; the browser and Mac separate rows by spacing.
            ItemSeparatorComponent={
              Platform.OS === "web"
                ? undefined
                : () => (
                    <View
                      style={{
                        marginLeft: threadRowInset + 38 + spacing.md,
                        height: 0.5,
                        backgroundColor: t.line,
                      }}
                    />
                  )
            }
            ListEmptyComponent={
              grouped ? undefined : (
                <View
                  style={
                    threads.isPending && !emptyFilter
                      ? { paddingHorizontal: spacing.page }
                      : {
                          padding: spacing.xl,
                          gap: spacing.md,
                          alignItems: "center",
                          marginTop: 60,
                        }
                  }
                >
                  {scope.kind === "drafts" &&
                  !list &&
                  !emptyFilter &&
                  !threads.isError ? null : emptyFilter ? (
                    <>
                      <Text style={{ color: t.secondary }}>
                        {expired
                          ? "Search expired. Enter your search again."
                          : missingInbox && accounts.isPending
                            ? "Checking inboxes…"
                            : missingInbox
                              ? "A saved inbox is unavailable. Reconnect it or leave the saved view."
                              : accounts.isPending
                                ? "Checking search account…"
                                : "The search account is unavailable. Choose another account in Search filters."}
                      </Text>
                      {expired && link("Clear search", () => router.setParams({ mailSearch: "" }))}
                    </>
                  ) : searching ? null : threads.isPending ? (
                    <MailLoading kind="inbox" label={`Loading ${title}`} />
                  ) : threads.isError ? (
                    <>
                      <Icon name="disconnected" size={36} color={t.secondary} />
                      <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
                        Mail isn’t available
                      </Text>
                      {link("Try again", () => void retryMailRead(() => threads.refetch()))}
                    </>
                  ) : (
                    <>
                      <Icon name={query ? "search" : "inbox"} size={36} color={t.secondary} />
                      <Text
                        style={{
                          color: t.ink,
                          fontSize: 20,
                          fontWeight: "600",
                          textAlign: "center",
                        }}
                      >
                        {query
                          ? partial
                            ? "No matches in synced mail"
                            : "No matching messages"
                          : list
                            ? `No conversations in ${list.title}`
                            : unconnected
                              ? "Your inbox starts here"
                              : filedView
                                ? "No updates"
                                : scope.kind === "inbox"
                                  ? "Nothing needs you"
                                  : snoozed
                                    ? "Nothing is snoozed"
                                    : `No messages in ${title}`}
                      </Text>
                      <Text style={{ color: t.secondary, fontSize: 15, textAlign: "center" }}>
                        {query
                          ? partial
                            ? "Some mail may still be missing. Refresh after sync finishes."
                            : "Try another search."
                          : list
                            ? "Choose another list or inbox."
                            : unconnected
                              ? "Connect a mailbox to see your messages."
                              : filedView
                                ? "Mail your rules take out of the inbox appears here."
                                : scope.kind === "inbox"
                                  ? "New messages will appear here."
                                  : snoozed
                                    ? "Conversations you snooze wait here until they return."
                                    : "Messages in this mailbox will appear here."}
                      </Text>
                      {unconnected &&
                        !query &&
                        !list &&
                        link("Connect a mailbox", () => router.push("/settings/connections"))}
                    </>
                  )}
                </View>
              )
            }
            onEndReached={() => {
              if (
                !grouped &&
                !emptyFilter &&
                threads.hasNextPage &&
                !threads.isFetching &&
                !threads.isFetchNextPageError
              )
                void threads.fetchNextPage();
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={
              emptyFilter || grouped ? undefined : threads.isFetchingNextPage ? (
                <ActivityIndicator accessibilityLabel="Loading more messages" />
              ) : threads.isFetchNextPageError ? (
                // Paging is automatic; the command appears only to retry a page that failed.
                link("Load more messages", () => void retryMailRead(() => threads.fetchNextPage()))
              ) : undefined
            }
          />
        </BehindSummary>
        {statusOpen && (
          <SummaryOverlay
            workspace="mail"
            top={pictureBottom - pictureOverlap}
            title={glance.data ? inboxSentence(glance.data) : "Checking your mail"}
            line={written?.message}
            written={
              written && {
                time: writtenTime(written.writtenAt),
                open: { label: "View summary history", onPress: () => setHistoryOpen(true) },
              }
            }
            action={
              need && {
                label: `Reply to ${senderName(need.from)}`,
                onPress: () => openThread(need.threadId, { reply: true }),
              }
            }
            dismiss={overlay.dismiss}
          />
        )}
        {statusOpen && !phone && (
          <View style={corner}>
            <RowActionButton
              placement="header"
              color={inboxPalette(glance.data).ink}
              action={{ id: "close", icon: "cancel", ...closeSummary(overlay) }}
            />
          </View>
        )}
        {/* Compose occupies its own row outside the scrolling message list. */}
        {sender && !writing && (!open || split) && (browser ?? outside)?.composeAction}
      </View>
      {historyOpen && written && (
        <StatusHistory latest={written} close={() => setHistoryOpen(false)} />
      )}
      {showLists && installed && summary && latestStatus ? (
        <StatusHistory latest={latestStatus} close={() => router.setParams({ summary: "" })} />
      ) : null}
      {split && !open && !composing && (
        <View
          accessibilityLabel="Message reader"
          style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.page }}
        >
          <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
            Select a conversation
          </Text>
          <Text style={{ color: t.secondary, marginTop: spacing.xs, textAlign: "center" }}>
            Use j and k to move between conversations. Press l to reply later.
          </Text>
        </View>
      )}
      {open && !composing && (
        <MailReader
          thread={open}
          onViewed={(thread) => void triage.markViewed(thread)}
          actions={actions(open, () => leaveFor(open.id))}
          leave={() => leaveFor(open.id)}
          compose
          needsYou={glance.data?.needsReply.some(({ threadId }) => threadId === open.id)}
          {...(browser?.reply
            ? { replying: { open: !!browser.replying, set: browser.reply } }
            : nativeReplying
              ? {
                  replying: {
                    open: true,
                    ...(nativeReplying.draft ? { draft: nativeReplying.draft } : {}),
                    ...(nativeReplying.onStarted ? { onStarted: nativeReplying.onStarted } : {}),
                    set: (next: boolean) => {
                      if (!next) setNativeReplying(null);
                    },
                  },
                }
              : {})}
          inline={!!browser}
          sheet={sheet}
          close={() => setOpen(null)}
        />
      )}
      {!open && sheet}
      {recapOpen && (
        <RecapSheet
          close={() => setRecapOpen(false)}
          open={(threadId) => {
            setRecapOpen(false);
            if (outside) return outside.open(threadId);
            void reader.current(threadId).then((thread) => thread && setOpen(thread));
          }}
        />
      )}
      {writing && sender && (
        <MailComposer
          start={newStart(sender)}
          close={() => setWriting(false)}
          {...(browser ? { onGuard: guardWriting } : {})}
        />
      )}
    </View>
  );
}

/** What the phone's Inbox adds to the header above it. */
function InboxHeader({ page }: { page: HeaderPage }) {
  useWorkspaceHeader(page);
  return null;
}

function PageTitle({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      numberOfLines={2}
      maxFontSizeMultiplier={1.6}
      style={{ color: t.ink, fontSize: 34, lineHeight: 38, fontWeight: "700", letterSpacing: -0.6 }}
    >
      {title}
    </Text>
  );
}

/** Why the Overview page has no groups: nothing is connected, or the read failed. */
function OverviewNotice({
  connect,
  retry,
}: {
  connect: boolean;
  retry: () => Promise<{ isError: boolean }>;
}) {
  const t = useTheme();
  return (
    <SettingsAccentProvider workspace="mail">
      <View style={{ gap: spacing.xs, alignItems: "flex-start" }}>
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          {connect ? "Connect a mailbox to see your mail sorted." : "Couldn’t sort your mail."}
        </Text>
        {connect ? (
          <Action label="Connect a mailbox" onPress={() => router.push("/settings/connections")} />
        ) : (
          <Action label="Try again" onPress={() => void retryMailRead(retry)} />
        )}
      </View>
    </SettingsAccentProvider>
  );
}

/** Everything above the rows, on a rounded sheet when a drawing opens the page. */
function ListHead({
  drawing,
  onHeight,
  resting = false,
  children,
}: {
  drawing: React.ReactNode;
  /** The phone holds its rows in place as this changes height. A browser does that itself. */
  onHeight?: (height: number) => void;
  /** Dimmed and out of reach during a selection, but still there so no row moves. */
  resting?: boolean;
  children: React.ReactNode;
}) {
  const t = useTheme();
  const room = { paddingHorizontal: spacing.page, paddingBottom: spacing.sm };
  if (!onHeight && !drawing)
    return (
      <View style={room}>
        <PageProblems />
        {children}
      </View>
    );
  return (
    <View
      onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}
      testID="mail-list-head"
      pointerEvents={resting ? "none" : "auto"}
      accessibilityElementsHidden={resting}
      importantForAccessibility={resting ? "no-hide-descendants" : "auto"}
      style={{ opacity: resting ? 0.35 : 1 }}
    >
      {drawing}
      <View
        style={[
          room,
          !!drawing && {
            marginTop: -pictureOverlap,
            paddingTop: spacing.page,
            borderTopLeftRadius: pictureOverlap,
            borderTopRightRadius: pictureOverlap,
            backgroundColor: t.canvas,
          },
        ]}
      >
        <PageProblems />
        {children}
      </View>
    </View>
  );
}
