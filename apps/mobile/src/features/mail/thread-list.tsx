import type { MailThreadSummary } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { BackLink } from "../../components/back-link";
import { Action } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { PageRefreshIndicator, usePageRefresh } from "../../components/page-refresh";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useWorkspaceHeaderInset } from "../../components/workspace-header-inset";
import { spacing, useTheme } from "../../theme";
import { MailComposer } from "./composer";
import {
  confirmMailRead,
  managedMailKey,
  retryMailRead,
  useMail,
  useMailAccounts,
  useMailRevalidation,
  useMailThreads,
} from "./data";
import { newStart } from "./draft-logic";
import { InboxControls } from "./inbox-controls";
import { InboxStatus } from "./inbox-status";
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
import { MailReader } from "./reader";
import { MailRefreshMark } from "./refresh-mark";
import { SnoozeSheet } from "./snooze-sheet";
import { SwipeConversation } from "./swipe-conversation";
import { ThreadRow } from "./thread-row";
import { type BulkAction, useMailTriage } from "./triage";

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
    accountIds: string[];
    thread: MailThreadSummary | null;
    open: (id: string | null) => void;
    writing: boolean;
    compose: (open: boolean) => void;
    sender?: string | undefined;
  };
}) {
  const t = useTheme();
  const inset = useWorkspaceHeaderInset();
  const { mailSearch = "" } = useLocalSearchParams<{ mailSearch?: string }>();
  const controls = useContext(InboxControls);
  const inboxFilter = !onBack ? controls?.accountIds : undefined;
  const { timeZone, owner, api } = useMail();
  const showLists = !!controls && !onBack;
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
  const emptyFilter = inboxFilter?.length === 0;
  const { threads, query, searching } = useMailThreads(
    scope,
    browser?.query ?? mailSearch,
    browser?.accountIds ?? inboxFilter,
    !emptyFilter,
    list?.id,
  );
  const accounts = useMailAccounts();
  const inbox = scope.kind === "inbox" && !browser?.accountIds.length && !inboxFilter;
  useMailRevalidation();
  const triage = useMailTriage();
  const cache = useQueryClient();
  const [nativeOpened, setNativeOpen] = useState<MailThreadSummary | null>(null);
  const [nativeWriting, setNativeWriting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // What a snooze sheet is choosing a time for: one conversation, or the selection.
  const [snoozing, setSnoozing] = useState<MailThreadSummary | "selection" | null>(null);
  const sender = browser ? browser.sender : accounts.data?.[0]?.accountId;
  const opened = browser ? browser.thread : nativeOpened;
  const writing = browser ? browser.writing : nativeWriting;
  const setWriting = browser?.compose ?? setNativeWriting;
  const setOpen = (thread: MailThreadSummary | null) =>
    browser ? browser.open(thread?.id ?? null) : setNativeOpen(thread);
  const snoozed = scope.kind === "snoozed";
  const rows = emptyFilter
    ? []
    : withMailChanges(mergeMailPages(threads.data?.pages), triage.changes, scopeTarget(scope));
  // The reader follows the listed conversation, so its actions act on the current state.
  const open = opened && (rows.find((thread) => thread.id === opened.id) ?? opened);
  const title = scope.kind === "inbox" && controls ? controls.title : scopeTitle(scope);
  // The selection is what is still listed: a conversation that left the list left it too.
  const picked = rows.filter((thread) => selected.includes(thread.id));
  const selecting = picked.length > 0;
  const [dismissed, setDismissed] = useState<string>();
  const latestStatus = managed.data?.latestStatus;
  const statusAvailable = showLists && inbox && !selecting && !query && !opened;
  const hosts = useQuery({
    queryKey: ["mail", owner, "managed-hosts"],
    queryFn: () => api.getManagedMailHostSetup(),
    enabled: !!owner && statusAvailable,
    meta: { scopedReadFeedback: true },
  });
  const installed = hosts.data?.schedules.some((s) => s.state === "active");
  const [waitingOpen, setWaitingOpen] = useState(false);
  const statusOpen =
    statusAvailable &&
    installed === true &&
    !list &&
    (latestStatus ? dismissed !== latestStatus.writtenAt : waitingOpen);
  const openStatus = () => {
    if (!hosts.data) {
      void retryMailRead(() => hosts.refetch());
      return;
    }
    if (!installed) {
      router.push("/mail/managed?view=automation");
      return;
    }
    if (latestStatus) setDismissed(undefined);
    else setWaitingOpen(true);
    if (list) chooseList(undefined);
  };
  const topInset = showLists ? 0 : inset;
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
  // A search shows a different list, so a selection never carries over to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the search changes.
  useEffect(() => setSelected([]), [query]);
  const perform = (action: BulkAction, until?: Date) =>
    triage.bulk(action, picked, setSelected, until);
  // How many selected conversations an action would change; its control names that number.
  const able = (action: Exclude<BulkAction, "snooze">) =>
    picked.filter((thread) => triage.allows(action, thread)).length;
  const actions = (thread: MailThreadSummary, onLeave?: () => void) =>
    triage.actions(thread, { onLeave, scope, onSnooze: () => setSnoozing(thread) });
  const sheet = snoozing && (
    <SnoozeSheet
      count={snoozing === "selection" ? picked.length : 1}
      close={() => setSnoozing(null)}
      choose={(until) => {
        setSnoozing(null);
        if (snoozing === "selection") perform("snooze", until);
        else triage.snooze(snoozing, until, () => setOpen(null));
      }}
    />
  );
  const unconnected = scope.kind === "inbox" && accounts.data?.length === 0;
  const refresh = usePageRefresh(undefined, () =>
    Promise.all([
      ...(!emptyFilter ? [confirmMailRead(threads.refetch())] : []),
      confirmMailRead(accounts.refetch()),
      ...(showLists ? [confirmMailRead(managed.refetch())] : []),
      ...(statusAvailable ? [confirmMailRead(hosts.refetch())] : []),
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
  const link = (label: string, onPress: () => void) => (
    <SettingsAccentProvider workspace="mail">
      <View style={{ alignItems: "center" }}>
        <Action label={label} onPress={onPress} />
      </View>
    </SettingsAccentProvider>
  );
  const heading = (
    <View style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: spacing.md }}>
      {!onBack && controls ? (
        <View style={{ flex: 1, minWidth: 0, minHeight: 44 }}>{controls.heading}</View>
      ) : (
        <Text
          accessibilityRole="header"
          style={{ color: t.ink, fontSize: 28, fontWeight: "700", flex: 1 }}
        >
          {title}
        </Text>
      )}
      {statusAvailable && (
        <Pressable
          accessibilityRole="button"
          disabled={hosts.isPending}
          accessibilityLabel={
            hosts.isPending
              ? "Checking Mail automation"
              : !hosts.data
                ? "Retry Mail automation"
                : installed
                  ? "Show agent status"
                  : "Set up Mail automation"
          }
          onPress={openStatus}
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
        >
          {hosts.isPending ? (
            <ActivityIndicator size="small" />
          ) : (
            <Icon name="agent" color={t.secondary} size={19} />
          )}
        </Pressable>
      )}
      {searching && <ActivityIndicator accessibilityLabel="Searching mail" />}
      {sender && browser ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Compose a message"
          style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
          onPress={() => setWriting(true)}
        >
          <Icon name="edit" size={22} color={t.ink} />
        </Pressable>
      ) : (
        !controls &&
        sender && (
          <SettingsAccentProvider workspace="mail">
            <Action label="New message" onPress={() => setWriting(true)} />
          </SettingsAccentProvider>
        )
      )}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {showLists && (
        <View
          pointerEvents={statusOpen ? "none" : "auto"}
          accessibilityElementsHidden={statusOpen}
          importantForAccessibility={statusOpen ? "no-hide-descendants" : "auto"}
          style={{
            opacity: statusOpen ? 0 : 1,
            paddingTop: inset,
            paddingHorizontal: spacing.page,
          }}
        >
          {heading}
          <MailListFilters
            lists={lists}
            selected={list?.id}
            choose={(id) => {
              chooseList(id);
              setSelected([]);
            }}
          />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <FlatList
          style={browser && open ? { display: "none" } : undefined}
          data={rows}
          keyExtractor={(thread) => thread.id}
          contentInsetAdjustmentBehavior="never"
          scrollIndicatorInsets={{ top: topInset }}
          contentContainerStyle={{
            paddingTop: topInset + spacing.sm,
            paddingBottom: 100,
            flexGrow: 1,
          }}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={<PageRefreshIndicator refresh={refresh} offset={topInset} />}
          ListHeaderComponent={
            <View style={{ paddingHorizontal: spacing.page, paddingBottom: spacing.sm }}>
              {refresh.refreshing && <MailRefreshMark />}
              {onBack && (
                <BackLink
                  label="Mailboxes"
                  accessibilityLabel="Back to mailboxes"
                  onPress={onBack}
                />
              )}
              {!showLists && heading}
              {!list && localDrafts}
              {scope.kind === "mailbox" && (
                <Text style={{ color: t.secondary, fontSize: 13, marginTop: spacing.xs }}>
                  {scope.account}
                </Text>
              )}
              {!!query && (
                <Text style={{ color: t.secondary, fontSize: 13, marginTop: spacing.xs }}>
                  Results for “{query}”
                </Text>
              )}
              {selecting && (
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
            </View>
          }
          renderItem={({ item }) => {
            const rowActions = actions(item);
            return (
              <SwipeConversation actions={rowActions} selecting={selecting}>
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
                  onSelect={() => toggle(item.id)}
                  onOpen={() => setOpen(item)}
                />
              </SwipeConversation>
            );
          }}
          ItemSeparatorComponent={() => (
            <View
              style={{
                marginLeft: spacing.md + 38 + spacing.md,
                height: 0.5,
                backgroundColor: t.line,
              }}
            />
          )}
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
                <Text style={{ color: t.secondary }}>
                  Select an inbox to see its conversations.
                </Text>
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
                      ? "No matching messages"
                      : list
                        ? `No conversations in ${list.title}`
                        : unconnected
                          ? "Your inbox starts here"
                          : scope.kind === "inbox"
                            ? "You’re all caught up"
                            : snoozed
                              ? "Nothing is snoozed"
                              : `No messages in ${title}`}
                  </Text>
                  <Text style={{ color: t.secondary, fontSize: 15, textAlign: "center" }}>
                    {query
                      ? "Try another search."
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
            if (threads.hasNextPage && !threads.isFetching && !threads.isFetchNextPageError)
              void threads.fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          ListFooterComponent={
            threads.isFetchingNextPage ? (
              <ActivityIndicator accessibilityLabel="Loading more messages" />
            ) : threads.isFetchNextPageError ? (
              // Paging is automatic; the command appears only to retry a page that failed.
              link("Load more messages", () => void retryMailRead(() => threads.fetchNextPage()))
            ) : undefined
          }
        />
      </View>
      {statusOpen && (
        <InboxStatus
          latest={latestStatus ?? null}
          inset={inset}
          dismiss={() => {
            if (latestStatus) setDismissed(latestStatus.writtenAt);
            setWaitingOpen(false);
          }}
        />
      )}
      {open && (
        <MailReader
          key={open.id}
          thread={open}
          onViewed={async (thread) => {
            const read = await triage.markViewed(thread);
            if (read && !browser) {
              setNativeOpen((current) => (current?.id === read.id ? read : current));
            }
          }}
          actions={actions(open, () => setOpen(null))}
          compose
          inline={!!browser}
          sheet={sheet}
          close={() => setOpen(null)}
        />
      )}
      {!open && sheet}
      {writing && sender && (
        <MailComposer start={newStart(sender)} close={() => setWriting(false)} />
      )}
    </View>
  );
}
