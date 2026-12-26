import {
  type MailDraft,
  type MailThreadSummary,
  mailFilingLabel,
  mailFilingSchema,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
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
import { PageProblems } from "../../components/feedback-places";
import { Action } from "../../components/forms/form-rows";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { Arrive } from "../../components/motion";
import {
  PageRefreshIndicator,
  PageRefreshMark,
  usePageRefresh,
} from "../../components/page-refresh";
import { pictureOverlap } from "../../components/picture";
import { hasPictures, PictureTone, usePictureScroll } from "../../components/picture-screen";
import { type RowAction, RowActionButton } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useWorkspaceListPadding } from "../../components/workspace-clearance";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { spacing, touchTarget, useTheme } from "../../theme";
import { confirm } from "../tasks/ui";
import { accountName, canRestoreMailView } from "./account-identity";
import { adjacentThread } from "./browser-state";
import { MailComposer } from "./composer";
import { type ComposerGuard, guardConversationComposer } from "./composer-guard";
import {
  confirmMailRead,
  managedMailKey,
  retryMailRead,
  useMail,
  useMailAccounts,
  useMailGlance,
  useMailRevalidation,
  useMailThreadRead,
  useMailThreads,
  useMailUpkeep,
} from "./data";
import { newStart } from "./draft-logic";
import { InboxControls } from "./inbox-controls";
import { InboxCounts } from "./inbox-counts";
import { InboxHero, inboxPalette } from "./inbox-hero";
import { InboxSections, InboxSectionTitle } from "./inbox-sections";
import { InboxStatus, StatusHistory } from "./inbox-status";
import { useMailKeyboard } from "./keyboard";
import { MailListFilters } from "./list-controls";
import { MailLoading } from "./loading";
import {
  conversations,
  MAIL_SELECTION_LIMIT,
  type MailScope,
  mergeMailPages,
  scopeTarget,
  scopeTitle,
  snoozeTime,
  withMailChanges,
} from "./logic";
import { NewSenderCard } from "./new-sender-card";
import { usePrivateMailSearch } from "./private-search";
import { type DraftStart, MailReader } from "./reader";
import { RecapSheet } from "./recap-sheet";
import {
  FILED_VIEW,
  useKeepInInbox,
  useMailRuleSummary,
  useMailSenderScreening,
  useScreenSender,
} from "./rules";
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
/** A filed conversation can also go back to the inbox, which takes the star's place in the menu. */
const holdOrder = ["keep", "star", "unread", "replyLater", "snooze", "unsnooze", "archive"];

/**
 * A mailbox's conversations with server search, paging and the reader. A long press on a row
 * starts a selection, whose bar acts on every selected conversation still listed.
 */
export function MailThreadList({
  scope,
  onBack,
  browser,
  localDrafts,
}: {
  scope: MailScope;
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
    mailSearch: routeSearch = "",
    mailThread,
    mailDraft,
    notification,
    reply,
    summary,
  } = useLocalSearchParams<{
    mailSearch?: string;
    mailThread?: string;
    /** A saved draft on `mailThread` to open for review (Siri's "Draft a reply to…"). */
    mailDraft?: string;
    notification?: string;
    /** Opens a reply to `mailThread` (the "Waiting on" widget's nudge). */
    reply?: string;
    summary?: string;
  }>();
  const controls = useContext(InboxControls);
  const inboxFilter = !onBack ? controls?.accountIds : undefined;
  const { timeZone, owner, api, epoch } = useMail();
  const privateSearch = usePrivateMailSearch(browser ? undefined : owner, epoch);
  const mailSearch = privateSearch.read(routeSearch);
  const expired = !browser && mailSearch === undefined;
  const showLists = !!controls && !onBack;
  // On the phone the inbox's title, menus and filters scroll with its list.
  const phone = hasPictures && showLists;
  const managed = useQuery({
    queryKey: managedMailKey(owner),
    queryFn: () => api.getManagedMailState(),
    enabled: !!owner && showLists,
    meta: { scopedReadFeedback: true },
  });
  const decisionThreads = new Set(
    managed.data?.decisions?.filter((d) => d.state === "open").map((d) => d.threadId),
  );
  const lists =
    managed.data?.lists
      .filter(
        (list) => list.enabled && (!list.expiresAt || Date.parse(list.expiresAt) > Date.now()),
      )
      .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)) ?? [];
  const [chosenList, chooseList] = useState<string>();
  const list = showLists ? lists.find((candidate) => candidate.id === chosenList) : undefined;
  // The main inbox applies the plain rules; the Filed chip lists what they took out.
  const ruled = showLists && scope.kind === "inbox";
  const filing = filings.find((kind) => chosenList === `${FILED_VIEW}:${kind}`);
  const filedView = ruled && (chosenList === FILED_VIEW || !!filing);
  const accounts = useMailAccounts();
  const pinned = browser ? browser.pinned : privateSearch.accounts(routeSearch);
  const selectedIds = browser?.accountIds ?? inboxFilter;
  const noInboxes = inboxFilter?.length === 0;
  // Check every saved inbox against the selection, then intersect the search with the folder.
  const selectedAccounts = noInboxes
    ? []
    : searchAccounts(accounts.data ?? [], { kind: "inbox" }, selectedIds);
  const inScope = searchAccounts(selectedAccounts, scope, pinned);
  const accountIds = pinned ? inScope.map((row) => row.accountId) : selectedIds;
  const searchContext = JSON.stringify([owner, epoch, scopeTarget(scope), pinned ?? selectedIds]);
  const { text: searchText, unavailable } = useBoundMailSearch(
    inScope,
    browser?.query ?? mailSearch ?? "",
    searchContext,
  );
  const missingInbox =
    (!!pinned && (accounts.isError || !canRestoreMailView(selectedAccounts, pinned, inScope))) ||
    (!onBack && controls?.unavailable) ||
    accountIds?.some((id) => !accounts.data?.some((account) => account.accountId === id));
  const emptyFilter = expired || noInboxes || unavailable || !!missingInbox;
  const { threads, query, searching } = useMailThreads(
    scope,
    searchText,
    accountIds,
    !emptyFilter,
    list?.id,
    ruled && !list ? (filedView ? "filed" : "sorted") : undefined,
    filedView ? filing : undefined,
  );
  // The drawing speaks for every inbox and no search, so a narrower view keeps the plain page.
  const wholeInbox = phone && ruled && !inboxFilter && !pinned;
  const glance = useMailGlance(wholeInbox);
  const unseen = glance.isError && !glance.data;
  const ruleSummary = useMailRuleSummary(ruled && (!wholeInbox || unseen));
  const keepInInbox = useKeepInInbox();
  const screening = useMailSenderScreening(ruled);
  const screenSender = useScreenSender();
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
  const inbox = scope.kind === "inbox" && !browser?.accountIds.length && !inboxFilter;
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
  const sender = emptyFilter
    ? undefined
    : browser
      ? browser.sender
      : accounts.data?.find(
          (account) => !accountIds?.length || accountIds.includes(account.accountId),
        )?.accountId;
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
      ).filter(inSelectedInbox);
  // The reader follows the listed conversation, so its actions act on the current state.
  const open =
    emptyFilter || !opened ? null : (rows.find((thread) => thread.id === opened.id) ?? opened);
  // Reading a conversation can take it off the list it was opened from, such as Unread. Its place
  // is kept, so next and previous still mean the conversations that were beside it.
  const listing = rows.map((thread) => thread.id);
  const placed = useRef(listing);
  if (open && listing.includes(open.id)) placed.current = listing;
  const around = (id: string | undefined) =>
    !id || listing.includes(id) || !placed.current.includes(id)
      ? listing
      : placed.current.filter((other) => other === id || listing.includes(other));
  const title = scope.kind === "inbox" && controls ? controls.title : scopeTitle(scope);
  const split = !!browser?.split;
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
  const [dismissed, setDismissed] = useState<string>();
  const latestStatus = managed.data?.latestStatus;
  // The phone keeps its page as it was while selecting, so the summary stays in place too.
  const statusAvailable = showLists && (phone || (!selecting && !opened));
  const hosts = useMailUpkeep();
  const installed = hosts.data?.schedules.some((s) => s.state === "active");
  const [waitingOpen, setWaitingOpen] = useState(false);
  const statusOpen =
    statusAvailable &&
    installed === true &&
    !list &&
    (waitingOpen || (inbox && !query && !!latestStatus && dismissed !== latestStatus.writtenAt));
  const listed = useRef<FlatList<MailThreadSummary>>(null);
  /** How far the list is scrolled, and how much room is above its first row. */
  const place = useRef({ offset: 0, above: 0 });
  const toTop = (animated: boolean) => {
    place.current.offset = 0;
    listed.current?.scrollToOffset({ offset: 0, animated });
  };
  const openStatus = () => {
    if (!installed) {
      router.push("/mail/managed?view=automation");
      return;
    }
    if (latestStatus) setDismissed(undefined);
    setWaitingOpen(true);
    if (list) chooseList(undefined);
    if (phone) toTop(true);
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
    // The phone's filters scroll away with the list, so a new list starts at its top.
    if (phone) toTop(false);
  }, [query, searchContext, list?.id, filedView, filing, emptyFilter]);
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
            label: "Move to inbox",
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
      // A row in the groups above may not be in this list, where selecting happens.
      ...(rows.some((row) => row.id === thread.id)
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
  const unconnected = scope.kind === "inbox" && accounts.data?.length === 0;
  const pictured =
    wholeInbox &&
    !searchText.trim() &&
    !query &&
    !list &&
    !filedView &&
    !emptyFilter &&
    !unconnected &&
    !unseen &&
    glance.data?.accounts.length !== 0;
  const sky = usePictureScroll();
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
  const openThread = (id: string, orClose = false) => {
    const row = rows.find((thread) => thread.id === id);
    if (row) return setOpen(row);
    const request = ++lastOpen.current;
    void readThread(id).then((thread) => {
      if ((thread || orClose) && request === lastOpen.current) setOpen(thread);
    });
  };
  /** Done with one conversation, on to the next in the group it is listed in, or back to the list. */
  const leaveFor = (id: string) => {
    // The groups describe the whole inbox, so a search or a list moves through its own rows.
    const grouped = wholeInbox && !query && !list && !filedView ? glance.data : undefined;
    const groups = [grouped?.needsReply, grouped?.waitingOn].map(
      (group) => group?.map(({ threadId }) => threadId) ?? [],
    );
    const ids = groups.find((group) => group.includes(id)) ?? around(id);
    const next = ids[ids.indexOf(id) + 1];
    if (!next || !ids.includes(id)) return setOpen(null);
    if (browser) return browser.step ? browser.step(next) : browser.open(next);
    openThread(next, true);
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
  const options = showLists && (phone || (!selecting && !statusOpen)) && (
    <RowActions
      label="Inbox options"
      placement="header"
      actions={[
        ...(statusAvailable
          ? [
              {
                id: "summary",
                label: installed ? "Show summary" : "Add an agent",
                icon: "history" as const,

                onPress: openStatus,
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
        {
          id: "settings",
          label: "Mail settings",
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
        // A browser filter line that wraps keeps the inbox menu beside its first line.
        alignItems: browser ? "flex-start" : "center",
        gap: spacing.md,
      }}
    >
      {!onBack && controls ? (
        <View style={{ flex: 1, minWidth: 0, minHeight: 44 }}>{controls.heading}</View>
      ) : (
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{ color: t.ink, fontSize: 28, fontWeight: "700", flex: 1 }}
        >
          {title}
        </Text>
      )}
      {!phone && options}
      {searching && <ActivityIndicator accessibilityLabel="Searching mail" />}
      {!controls && sender && (
        <SettingsAccentProvider workspace="mail">
          <Action label="New message" onPress={() => setWriting(true)} />
        </SettingsAccentProvider>
      )}
    </View>
  );
  const counts = ruled && !list && !filedView && !query && ruleSummary.data && (
    <InboxCounts summary={ruleSummary.data} search={runSearch} recap={() => setRecapOpen(true)} />
  );
  const newSender = ruled &&
    !list &&
    !filedView &&
    !query &&
    (phone || !selecting) &&
    screening.data?.next &&
    !screenSender.busy(screening.data.next.address) && (
      <NewSenderCard
        key={screening.data.next.address}
        sender={screening.data.next}
        pending={screening.data.pending}
        answer={(decision) => {
          const address = screening.data?.next?.address;
          if (address) void screenSender(address, decision);
        }}
      />
    );
  const filters = (
    <MailListFilters
      lists={lists}
      filed={ruled}
      selected={filedView ? FILED_VIEW : list?.id}
      choose={(id) => {
        chooseList(id);
        setSelected([]);
      }}
    />
  );
  const status = {
    latest: latestStatus ?? null,
    dismiss: () => {
      if (latestStatus) setDismissed(latestStatus.writtenAt);
      setWaitingOpen(false);
    },
  };
  const note = statusOpen && <InboxStatus {...status} />;
  const phoneTitle = filedView
    ? filing
      ? mailFilingLabel[filing]
      : "Filed"
    : (list?.title ?? scopeTitle(scope));
  const firstPage = new Set(threads.data?.pages[0]?.map(({ id }) => id));
  // The groups go above this list, so its title waits with them instead of being pushed down.
  const settling = pictured && glance.isPending && threads.isPending;
  /** The phone page above the rows: the groups under a drawing, then this list's own controls. */
  const phoneHead = phone && (
    <View style={{ gap: spacing.md }}>
      {pictured && (
        <InboxSections
          glance={glance.data}
          newest={rows.filter((row) => firstPage.has(row.id))}
          open={openThread}
          hold={hold}
          search={runSearch}
          filed={(kind) => {
            chooseList(`${FILED_VIEW}:${kind}`);
            setSelected([]);
          }}
          summary={note}
          question={newSender}
        />
      )}
      {!settling && (
        <View>
          <View style={{ minHeight: touchTarget, flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              {pictured ? (
                <InboxSectionTitle title={phoneTitle} />
              ) : (
                <Text
                  accessibilityRole="header"
                  numberOfLines={2}
                  maxFontSizeMultiplier={1.6}
                  style={{ color: t.ink, fontSize: 28, fontWeight: "700" }}
                >
                  {phoneTitle}
                </Text>
              )}
            </View>
            {options}
          </View>
          {heading}
          {filters}
        </View>
      )}
      {!pictured && note}
      {!pictured && counts}
      {!pictured && newSender}
    </View>
  );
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
            ? { width: "42%", minWidth: 320, maxWidth: 460 }
            : covered
              ? { display: "none" }
              : { flex: 1 }
        }
      >
        {phone && (
          <PictureTone
            palette={pictured && !selecting ? inboxPalette(glance.data) : null}
            scroll={sky}
          />
        )}
        {showLists && !covered && (!phone || selecting) && (
          <View
            pointerEvents={statusOpen && !phone ? "none" : "auto"}
            accessibilityElementsHidden={statusOpen && !phone}
            importantForAccessibility={statusOpen && !phone ? "no-hide-descendants" : "auto"}
            style={{
              paddingTop: inset,
              paddingHorizontal: spacing.page,
              // Over the phone's list, not above it, so selecting moves nothing.
              ...(phone && {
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
              heading
            )}
            {!selecting && filters}
          </View>
        )}
        <FlatList
          ref={listed}
          {...(phone && {
            scrollEventThrottle: 16,
            onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
              place.current.offset = event.nativeEvent.contentOffset.y;
              sky.onScroll(event);
            },
          })}
          style={covered ? { display: "none" } : undefined}
          data={rows}
          {...(query ? { maintainVisibleContentPosition: { minIndexForVisible: 1 } } : {})}
          keyExtractor={(thread) => thread.id}
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: topInset }}
          contentContainerStyle={{
            paddingTop: pictured ? 0 : topInset + (phone ? 0 : spacing.sm),
            paddingBottom: bottom,
            flexGrow: 1,
          }}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={<PageRefreshIndicator refresh={refresh} offset={topInset} />}
          ListHeaderComponent={
            <ListHead
              drawing={
                pictured && (
                  <View onLayout={sky.onLayout}>
                    <InboxHero
                      glance={glance.data}
                      inset={inset}
                      open={openThread}
                      recap={() => setRecapOpen(true)}
                    />
                    <PageRefreshMark refreshing={refresh.refreshing} top={inset} />
                  </View>
                )
              }
              {...(phone && { onHeight: placeRows, resting: selecting })}
            >
              {!pictured && (
                <PageRefreshMark refreshing={refresh.refreshing} top={phone ? 0 : -spacing.sm} />
              )}
              {phoneHead}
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
              {!phone && newSender}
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
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      marginTop: spacing.sm,
                      marginLeft: -spacing.md,
                    }}
                  >
                    <Text style={{ color: t.ink, paddingHorizontal: spacing.md }}>
                      {picked.length} selected
                    </Text>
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
                  </View>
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
            <View
              style={
                threads.isPending && !emptyFilter
                  ? { paddingHorizontal: spacing.page }
                  : { padding: spacing.xl, gap: spacing.md, alignItems: "center", marginTop: 60 }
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
                          ? "A selected inbox is unavailable. Reconnect it or choose another inbox."
                          : noInboxes
                            ? "Select an inbox to see its conversations."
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
                  <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
                    {query
                      ? partial
                        ? "No matches in synced mail"
                        : "No matching messages"
                      : list
                        ? `No conversations in ${list.title}`
                        : unconnected
                          ? "Your inbox starts here"
                          : scope.kind === "inbox"
                            ? pictured
                              ? "Your inbox is empty"
                              : "Nothing needs you"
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
                          ? "Connect a mailbox in Settings to see your messages."
                          : scope.kind === "inbox"
                            ? "New messages will appear here."
                            : snoozed
                              ? "Conversations you snooze wait here until they return."
                              : "Messages in this mailbox will appear here."}
                  </Text>
                </>
              )}
            </View>
          }
          onEndReached={() => {
            if (
              !emptyFilter &&
              threads.hasNextPage &&
              !threads.isFetching &&
              !threads.isFetchNextPageError
            )
              void threads.fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            emptyFilter ? undefined : threads.isFetchingNextPage ? (
              <ActivityIndicator accessibilityLabel="Loading more messages" />
            ) : threads.isFetchNextPageError ? (
              // Paging is automatic; the command appears only to retry a page that failed.
              link("Load more messages", () => void retryMailRead(() => threads.fetchNextPage()))
            ) : undefined
          }
        />
        {/* The browser composes from a floating action over its list, as the iPhone docks it. */}
        {sender && !writing && (!open || split) && browser?.composeAction}
      </View>
      {showLists && installed && summary && latestStatus ? (
        <StatusHistory latest={latestStatus} close={() => router.setParams({ summary: "" })} />
      ) : null}
      {statusOpen && !phone && <InboxStatus {...status} inset={inset} />}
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

/** Everything above the rows, on a rounded sheet when a drawing opens the page. */
function ListHead({
  drawing,
  onHeight,
  resting = false,
  children,
}: {
  drawing: React.ReactNode;
  onHeight?: (height: number) => void;
  /** Dimmed and out of reach during a selection, but still there so no row moves. */
  resting?: boolean;
  children: React.ReactNode;
}) {
  const t = useTheme();
  const room = { paddingHorizontal: spacing.page, paddingBottom: spacing.sm };
  if (!onHeight)
    return (
      <View style={room}>
        <PageProblems />
        {children}
      </View>
    );
  return (
    <View
      onLayout={({ nativeEvent }) => onHeight(nativeEvent.layout.height)}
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
