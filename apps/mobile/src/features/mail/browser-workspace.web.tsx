import { ApiClientError } from "@personal-os/api-client";
import type { MailDestination } from "@personal-os/client-features/navigation";
import { mailThreadSummarySchema } from "@personal-os/domain";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/renderer";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, useWindowDimensions, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Action } from "../../components/forms/form-rows";
import { GlassButton } from "../../components/glass-button";
import { useSettingsAccent } from "../../components/settings-accent";
import { spacing, useTheme } from "../../theme";
import { useMacCompose } from "../shell/mac-window";
import { canRestoreMailView, defaultMailSender } from "./account-identity";
import {
  browserMailScope,
  browserMailSearchScope,
  type MailFolder,
  type MailLocationChange,
  mailLocationWith,
  originatingMailbox,
  readMailLocation,
  staleMailThread,
} from "./browser-state";
import { MailComposer } from "./composer";
import { type ComposerGuard, guardConversationComposer, leaveConversation } from "./composer-guard";
import { useMail, useMailAccounts, useMailConversationLayout } from "./data";
import { newStart } from "./draft-logic";
import { InboxControls, mailViews } from "./inbox-controls";
import { MailFilters } from "./list-controls";
import { mailboxLabel, sortMailboxes } from "./logic";
import { MailboxesScreen } from "./mailboxes";
import { usePrivateMailSearch } from "./private-search";
import { MailReader } from "./reader";
import { MailThreadList } from "./thread-list";

/** The sidebar holds the mailboxes, so the row offers the everyday views. */
const besideSidebar = new Set<string>(["scheduled", "archive", "spam", "trash"]);
const views = mailViews.filter((view) => !besideSidebar.has(view.id));
/** The views the address can name. Main, Updates and lists narrow `all` within this visit. */
const addressed = ["all", "unread", "starred", "snoozed", "sent", "drafts"] as const;

/** Narrower windows show the list or the reader, as the web reader does at 900px and below. */
const splitMinimumWidth = 900;
/** The list beside a readable message. The rail, sidebar and agent chat leave Mail less than the window. */
const splitMinimumRoom = 720;

/**
 * Mail in the browser (NOH-151). Accounts, mailbox, list scope, the open conversation and the
 * `layout=desktop` split view use the shared Mail destination. Private search references support
 * Back within this session and expire on reload. A conversation opened from the
 * list closes back to that list. The workspace header, sidebar and dock own the account, view,
 * mailbox and search controls, so this page shows only the list and the reader.
 */
export function BrowserMailWorkspace() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const location = readMailLocation(search);
  // The guard only routes readable addresses here; anything else goes to the default list.
  // setParams appends a new query key. Reordering the same parameters with a route
  // replacement would remount a live editor and focus its recipient instead of Search.
  const replacement = !location
    ? "/mail"
    : location.canonical || sameParameters(location.href, search)
      ? null
      : location.href;
  useEffect(() => {
    if (replacement) navigate(replacement, { replace: true });
  }, [replacement, navigate]);
  return location ? <Workspace destination={location.destination} /> : null;
}

function sameParameters(href: string, search: string) {
  const canonical = new URLSearchParams(href.split("?")[1]);
  const current = new URLSearchParams(search);
  canonical.sort();
  current.sort();
  return canonical.toString() === current.toString();
}

function Workspace({ destination }: { destination: MailDestination }) {
  const t = useTheme();
  const navigate = useRendererNavigate();
  const { api, owner, epoch } = useMail();
  const searchScope = browserMailSearchScope(destination);
  const privateSearch = usePrivateMailSearch(owner, epoch, searchScope);
  const query = privateSearch.read(destination.q ?? "");
  const accounts = useMailAccounts();
  const conversationLayout = useMailConversationLayout();
  const { width } = useWindowDimensions();
  const [room, setRoom] = useState<number>();
  const accent = useSettingsAccent("mail");
  const { mailbox: folderId, thread: threadId, scope } = destination;
  const pinned = privateSearch.accounts(destination.q ?? "");
  const accountIds = pinned ?? destination.accounts;
  // Whether the open conversation was pushed over its list in this view, so closing it goes back.
  const pushed = useRef(false);
  // A new message beside the drafts list is asked before the list is left, as any other is.
  const releaseWriting = useRef<(() => void) | null>(null);
  const guardWriting = (guard: ComposerGuard | null) => {
    releaseWriting.current?.();
    releaseWriting.current = guard && guardConversationComposer(guard);
  };
  const [draftOpen, setDraftOpen] = useState(false);
  const go = (change: MailLocationChange, options?: { replace?: boolean }, then?: () => void) => {
    const move = () => {
      pushed.current = false;
      then?.();
      navigate(mailLocationWith(destination, change), options);
    };
    // Leaving the open conversation would discard a reply written in it: ask that reply first.
    // A new message takes the reader's place, except beside Drafts, so it asks first too.
    const replaces = change.compose === "new" && !!threadId && scope !== "drafts";
    const changesList =
      change.accounts !== undefined || change.scope !== undefined || change.mailbox !== undefined;
    if (changesList || replaces || (change.thread !== undefined && change.thread !== threadId))
      leaveConversation(move);
    else move();
  };
  const allAccounts = accounts.data ?? [];
  const every = !accountIds.length;
  const chosen = allAccounts.filter((account) => every || accountIds.includes(account.accountId));
  const awaitingAccounts = (!every || !!folderId) && !accounts.data;
  const missing =
    accountIds.some((id) => !allAccounts.some((row) => row.accountId === id)) ||
    (!!pinned && (accounts.isError || !canRestoreMailView(allAccounts, pinned)));
  const folders: MailFolder[] = (accounts.data ?? []).flatMap((account) =>
    sortMailboxes(account.mailboxes).map((mailbox) => ({
      id: mailbox.id,
      name: mailboxLabel(mailbox),
      accountId: account.accountId,
      accountLabel: account.label,
    })),
  );
  const folder = folders.find((candidate) => candidate.id === folderId);
  const wrongFolder = !!folderId && (!folder || (!every && !accountIds.includes(folder.accountId)));
  const blocked = query === undefined || awaitingAccounts || missing || wrongFolder;
  const selected = useQuery({
    queryKey: ["mail", owner, "selected-summary", threadId, epoch, searchScope],
    enabled: !!owner && !!threadId && !blocked,
    queryFn: async () => mailThreadSummarySchema.parse(await api.getMailThread(threadId ?? "")),
    gcTime: 0,
    retry: false,
  });
  // A thread URL is independent from its inbox selection. Check the loaded summary
  // before passing it to either reader, including the reply beside the drafts list.
  const wrongThread =
    !!selected.data &&
    ((!every && !accountIds.includes(selected.data.accountId)) ||
      (folder && scope !== "drafts" && selected.data.accountId !== folder.accountId));
  const failure = selected.error;
  const stale =
    !blocked && failure
      ? staleMailThread(destination, failure instanceof ApiClientError ? failure.status : undefined)
      : null;
  const staleHref = stale?.href;
  const staleNotice = stale?.notice;
  useEffect(() => {
    if (!staleHref) return;
    // A conversation that went away (its last message removed) may still hold a reply: ask it
    // before the reader unmounts, as any other way out of the conversation does.
    leaveConversation(() => {
      if (staleNotice) actionToast(staleNotice).message();
      pushed.current = false;
      navigate(staleHref, { replace: true });
    });
  }, [staleHref, staleNotice, navigate]);
  const listScope = browserMailScope(destination, folder);
  const sender = folder?.accountId ?? (folderId ? undefined : defaultMailSender(chosen));
  // The address can ask for the split view; otherwise a wide window follows the account's
  // conversation layout, which defaults to the reader beside the list, as the web reader does.
  const split =
    destination.layout === "desktop" ||
    (width > splitMinimumWidth &&
      (room === undefined || room >= splitMinimumRoom) &&
      conversationLayout === "split");
  const [narrowed, setNarrowed] = useState<string>();
  const whole = scope === "all" && !folderId;
  useEffect(() => {
    if (!whole) setNarrowed(undefined);
  }, [whole]);
  // A mailbox from the sidebar is none of the row's views.
  const view = folderId && scope !== "drafts" ? "" : whole ? (narrowed ?? "all") : scope;
  // Every choice covers every inbox, so it also leaves a mailbox or an inbox the address names.
  const chooseView = (id: string) => {
    const named = addressed.find((known) => known === id);
    const narrow = () => setNarrowed(named ? undefined : id);
    const next = named ?? "all";
    if (next === scope && !folderId && !accountIds.length) return narrow();
    go(
      {
        scope: next,
        mailbox: null,
        accounts: [],
        thread: null,
        ...(folderId || accountIds.length ? { q: null } : {}),
      },
      undefined,
      narrow,
    );
  };
  // A separate action row keeps even a partially scrolled Star target clear of Compose.
  const composeAction = (
    <div
      style={{
        display: "flex",
        position: "relative",
        zIndex: 3,
        justifyContent: "flex-end",
        flexShrink: 0,
        padding: "4px 20px var(--floating-action-bottom, 16px)",
      }}
    >
      <GlassButton
        size="floating"
        label="New message"
        icon="add"
        tint={accent}
        onPress={() => go({ compose: "new" })}
      />
    </div>
  );
  // The Mac File menu's New Message opens the same composer as the floating button.
  useMacCompose(
    !blocked && !wrongThread && sender && destination.compose !== "new" && !draftOpen
      ? () => go({ compose: "new" })
      : null,
  );
  const replyEnds = destination.compose === "reply" ? { compose: null } : {};
  const open = (thread: string | null) => {
    if (!thread) return close();
    const composing = destination.compose === "new";
    if (thread === threadId && !composing) return;
    leaveConversation(() => {
      // Back never returns to a message the person agreed to leave.
      const replace = !!threadId || composing;
      // A reply belongs to the conversation it was opened in, and a new message covers the reader.
      const ends = destination.compose ? { compose: null } : {};
      navigate(mailLocationWith(destination, { thread, ...ends }), { replace });
      if (!replace) pushed.current = true;
    });
  };
  const close = () => leaveConversation(closeConversation);
  const closeConversation = () => {
    const history = (globalThis as { history?: { back(): void } }).history;
    if (pushed.current && history) {
      pushed.current = false;
      history.back();
      return;
    }
    navigate(originatingMailbox(destination), { replace: true });
  };
  if (query === undefined)
    return (
      <View style={{ padding: spacing.page }}>
        <Text style={{ color: t.ink }}>Search expired. Clear it to search again.</Text>
        <Action
          label="Clear search"
          onPress={() => go({ q: null, thread: null, compose: null }, { replace: true })}
        />
      </View>
    );
  if (awaitingAccounts)
    return accounts.isError ? (
      <View style={{ padding: spacing.page }}>
        <Text style={{ color: t.ink }}>Couldn’t check the selected inbox.</Text>
        <Action label="Try again" onPress={() => void accounts.refetch()} />
      </View>
    ) : (
      <ActivityIndicator accessibilityLabel="Checking inboxes" />
    );
  if (missing)
    return (
      <View style={{ padding: spacing.page }}>
        <Text style={{ color: t.ink }}>
          A selected inbox is unavailable. Reconnect it or show every inbox.
        </Text>
        <Action label="Show all inboxes" onPress={() => chooseView("all")} />
      </View>
    );
  if (wrongFolder || wrongThread)
    return (
      <View style={{ padding: spacing.page }}>
        <Text style={{ color: t.ink }}>
          {wrongFolder
            ? "Mailbox unavailable in the selected inboxes."
            : "Conversation unavailable in the selected inboxes."}
        </Text>
        <button
          type="button"
          onClick={() =>
            go(
              {
                thread: null,
                compose: null,
                ...(wrongFolder ? { mailbox: null, q: null } : {}),
              },
              { replace: true },
            )
          }
        >
          Return to selected inboxes
        </button>
      </View>
    );
  const writingNew = !!sender && destination.compose === "new";
  const pane = (flex: number, front: boolean) => ({
    flex,
    minWidth: 0,
    minHeight: 0,
    display: split || front ? ("flex" as const) : ("none" as const),
  });
  return (
    <InboxControls.Provider value={{ views, chosen: view, choose: chooseView }}>
      <View
        onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}
        style={{ flex: 1, minHeight: 0, backgroundColor: t.canvas }}
      >
        {threadId && selected.isPending && (
          <ActivityIndicator accessibilityLabel="Opening conversation" />
        )}
        {threadId && selected.isError && (
          <View style={{ paddingHorizontal: spacing.page, gap: spacing.xs }}>
            <Text style={{ color: t.secondary }}>
              {stale ? (staleNotice ?? "Conversation unavailable.") : "Conversation unavailable."}
            </Text>
            {!stale && <Action label="Try again" onPress={() => void selected.refetch()} />}
            <Action label="Return to mailbox" onPress={close} />
          </View>
        )}
        {scope === "drafts" ? (
          <>
            {/* The split view puts a conversation or a new message beside the drafts list. With
              room for one, the newest shows and the rest wait behind it, keeping what was typed. */}
            <View
              accessibilityLabel="Drafts"
              style={{
                flex: 1,
                minHeight: 0,
                flexDirection: split && (selected.data || writingNew) ? "row" : "column",
              }}
            >
              <View style={pane(1, !selected.data && !writingNew)}>
                <View style={{ minHeight: 44, paddingHorizontal: spacing.page }}>
                  <MailFilters />
                </View>
                <MailboxesScreen
                  draftsOnly
                  beside={split && !selected.data && !writingNew}
                  onWriting={setDraftOpen}
                  accountIds={[...accountIds]}
                  search={query}
                />
              </View>
              {selected.data && (
                <View style={pane(2, !writingNew)}>
                  <MailReader
                    key={selected.data.id}
                    thread={selected.data}
                    compose
                    replying={{
                      open: destination.compose === "reply",
                      set: (replying) => go({ compose: replying ? "reply" : null }),
                    }}
                    inline
                    close={close}
                  />
                </View>
              )}
              {writingNew && (
                <View style={pane(2, true)}>
                  <MailComposer
                    start={newStart(sender)}
                    close={() => go({ compose: null })}
                    onGuard={guardWriting}
                  />
                </View>
              )}
            </View>
            {/* The button would lie over the draft being written. */}
            {sender && destination.compose !== "new" && !draftOpen && composeAction}
          </>
        ) : (
          <MailThreadList
            // Only another mailbox or inbox is a new page. A view changes the rows in place.
            key={[folderId, ...accountIds].join("/")}
            scope={listScope}
            browser={{
              query,
              search: (q, ids) => go({ q: privateSearch.save(q, ids), thread: null, ...replyEnds }),
              pinned,
              accountIds: [...accountIds],
              thread: selected.data ?? null,
              open,
              step: (thread) =>
                leaveConversation(() =>
                  navigate(mailLocationWith(destination, { thread, ...replyEnds }), {
                    replace: true,
                  }),
                ),
              writing: destination.compose === "new",
              compose: (writing) => go({ compose: writing ? "new" : null }),
              replying: destination.compose === "reply",
              reply: (replying) => go({ compose: replying ? "reply" : null }),
              sender,
              split,
              composeAction,
            }}
          />
        )}
      </View>
    </InboxControls.Provider>
  );
}
