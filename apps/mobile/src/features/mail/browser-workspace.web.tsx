import { ApiClientError } from "@personal-os/api-client";
import type { MailDestination } from "@personal-os/client-features/navigation";
import { mailThreadSummarySchema } from "@personal-os/domain";
import { RendererLink, useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { toast } from "sonner-native";
import { spacing, useTheme } from "../../theme";
import {
  browserMailScope,
  type MailFolder,
  type MailLocationChange,
  mailLocationWith,
  originatingMailbox,
  readMailLocation,
  staleMailThread,
} from "./browser-state";
import { MailComposer } from "./composer";
import { leaveConversation } from "./composer-guard";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { mailboxLabel, sortMailboxes } from "./logic";
import { MailboxesScreen } from "./mailboxes";
import { MailReader } from "./reader";
import { MailThreadList } from "./thread-list";

const scopes = [
  ["all", "All mail"],
  ["unread", "Unread"],
  ["starred", "Starred"],
  ["snoozed", "Snoozed"],
  ["sent", "Sent"],
  ["drafts", "Drafts"],
] as const satisfies readonly [MailDestination["scope"], string][];

/**
 * Mail in the browser (NOH-151). The address is the state: accounts, mailbox, list scope, search,
 * the open conversation and the `layout=desktop` split view all read and write the shared Mail
 * destination, so reload, back and links reopen the same view. A conversation opened from the
 * list closes back to that list.
 */
export function BrowserMailWorkspace() {
  const { search } = useRendererLocation();
  const navigate = useRendererNavigate();
  const location = readMailLocation(search);
  // The guard only routes readable addresses here; anything else goes to the default list.
  const replacement = !location ? "/mail" : location.canonical ? null : location.href;
  useEffect(() => {
    if (replacement) navigate(replacement, { replace: true });
  }, [replacement, navigate]);
  return location ? <Workspace destination={location.destination} /> : null;
}

function Workspace({ destination }: { destination: MailDestination }) {
  const t = useTheme();
  const navigate = useRendererNavigate();
  const { api, owner } = useMail();
  const accounts = useMailAccounts();
  const { accounts: accountIds, mailbox: folderId, thread: threadId, scope } = destination;
  // Whether the open conversation was pushed over its list in this view, so closing it goes back.
  const pushed = useRef(false);
  const go = (change: MailLocationChange, options?: { replace?: boolean }) => {
    const move = () => {
      pushed.current = false;
      navigate(mailLocationWith(destination, change), options);
    };
    // Leaving the open conversation would discard a reply written in it: ask that reply first.
    if (change.thread !== undefined && change.thread !== threadId) leaveConversation(move);
    else move();
  };
  const selected = useQuery({
    queryKey: ["mail", owner, "selected-summary", threadId],
    enabled: !!owner && !!threadId,
    queryFn: async () => mailThreadSummarySchema.parse(await api.getMailThread(threadId ?? "")),
    gcTime: 0,
    retry: false,
  });
  const failure = selected.error;
  const stale = failure
    ? staleMailThread(destination, failure instanceof ApiClientError ? failure.status : undefined)
    : null;
  const staleHref = stale?.href;
  const staleNotice = stale?.notice;
  useEffect(() => {
    if (!staleHref) return;
    // A conversation that went away (its last message removed) may still hold a reply: ask it
    // before the reader unmounts, as any other way out of the conversation does.
    leaveConversation(() => {
      if (staleNotice) toast(staleNotice);
      pushed.current = false;
      navigate(staleHref, { replace: true });
    });
  }, [staleHref, staleNotice, navigate]);
  const folders: MailFolder[] = (accounts.data ?? []).flatMap((account) =>
    sortMailboxes(account.mailboxes).map((mailbox) => ({
      id: mailbox.id,
      name: mailboxLabel(mailbox),
      accountId: account.accountId,
      accountLabel: account.label,
    })),
  );
  const folder = folders.find((candidate) => candidate.id === folderId);
  const listScope = browserMailScope(destination, folder);
  const options = folders.filter(
    (candidate) => !accountIds.length || accountIds.includes(candidate.accountId),
  );
  const sender =
    folder?.accountId ??
    (folderId
      ? undefined
      : accounts.data?.find(
          (account) => !accountIds.length || accountIds.includes(account.accountId),
        )?.accountId);
  const split = destination.layout === "desktop";
  const replyEnds = destination.compose === "reply" ? { compose: null } : {};
  const open = (thread: string | null) => {
    if (!thread) return close();
    if (thread === threadId) return;
    leaveConversation(() => {
      const replace = !!threadId;
      // A reply belongs to the conversation it was opened in.
      navigate(mailLocationWith(destination, { thread, ...replyEnds }), { replace });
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
  const fieldClass = "max-w-full rounded-md border bg-background p-2 text-sm";
  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: t.canvas }}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <label className="sr-only" htmlFor="expo-mail-account">
          Mail account
        </label>
        <select
          id="expo-mail-account"
          className={fieldClass}
          value={accountIds.length > 1 ? "several" : (accountIds[0] ?? "all")}
          onChange={(event) => {
            const chosen = event.target.value === "all" ? [] : [event.target.value];
            const keepsFolder = !folder || !chosen.length || chosen.includes(folder.accountId);
            go({ accounts: chosen, thread: null, ...(keepsFolder ? {} : { mailbox: null }) });
          }}
        >
          <option value="all">All accounts</option>
          {accountIds.length > 1 && (
            <option value="several" disabled>
              {accountIds.length} accounts
            </option>
          )}
          {(accounts.data ?? []).map((account) => (
            <option key={account.accountId} value={account.accountId}>
              {account.label}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="expo-mail-folder">
          Mailbox folder
        </label>
        <select
          id="expo-mail-folder"
          className={fieldClass}
          value={(scope !== "drafts" && folderId) || "inbox"}
          onChange={(event) => {
            const mailbox = options.some((m) => m.id === event.target.value)
              ? event.target.value
              : null;
            go({
              mailbox,
              thread: null,
              ...(mailbox && scope === "drafts" ? { scope: "all" } : {}),
            });
          }}
        >
          <option value="inbox">All inboxes</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.accountLabel} · {m.name}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="expo-mail-scope">
          Show
        </label>
        <select
          id="expo-mail-scope"
          className={fieldClass}
          value={scope}
          onChange={(event) =>
            go({ scope: event.target.value as MailDestination["scope"], thread: null })
          }
        >
          {scopes.map(([value, label]) => (
            <option
              key={value}
              value={value}
              disabled={value === "drafts" && !!folderId && scope !== "drafts"}
            >
              {label}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="expo-mail-search">
          Search mail
        </label>
        <input
          id="expo-mail-search"
          type="search"
          className={fieldClass}
          placeholder="Search mail"
          maxLength={200}
          value={destination.q ?? ""}
          onChange={(event) => go({ q: event.target.value, thread: null }, { replace: true })}
        />
        <RendererLink className="min-h-10 px-2 py-2 text-sm" to="/mail/managed">
          Review lists
        </RendererLink>
        <button
          type="button"
          aria-pressed={split}
          className="ml-auto min-h-10 px-2 text-sm text-muted-foreground"
          onClick={() => go({ layout: split ? null : "desktop" }, { replace: true })}
        >
          Split view
        </button>
      </div>
      {threadId && selected.isPending && (
        <ActivityIndicator accessibilityLabel="Opening conversation" />
      )}
      {threadId && selected.isError && (
        <View style={{ paddingHorizontal: spacing.page, gap: spacing.xs }}>
          <Text style={{ color: t.secondary }}>
            {stale ? (staleNotice ?? "Conversation unavailable.") : "Conversation unavailable."}
          </Text>
          {!stale && (
            <button type="button" onClick={() => void selected.refetch()}>
              Try again
            </button>
          )}
          <button type="button" onClick={close}>
            Return to mailbox
          </button>
        </View>
      )}
      {scope === "drafts" ? (
        <>
          {sender && (
            <button
              type="button"
              className="self-end min-h-10 px-4 text-sm"
              onClick={() => go({ compose: "new" })}
            >
              New message
            </button>
          )}
          {/* The web reader keeps a conversation open beside the drafts list; the split view
              puts them side by side, as the conversation list does. */}
          <View
            accessibilityLabel="Drafts"
            style={{
              flex: 1,
              minHeight: 0,
              flexDirection: split && selected.data ? "row" : "column",
            }}
          >
            <View style={split && selected.data ? { flex: 1, minWidth: 0 } : undefined}>
              <MailboxesScreen
                draftsOnly
                accountIds={[...accountIds]}
                search={destination.q ?? ""}
              />
            </View>
            {selected.data && (
              <View style={split ? { flex: 2, minWidth: 0 } : undefined}>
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
          </View>
          {sender && destination.compose === "new" && (
            <MailComposer start={newStart(sender)} close={() => go({ compose: null })} />
          )}
        </>
      ) : (
        <MailThreadList
          key={[
            listScope.kind,
            folderId,
            listScope.kind === "mailbox" && listScope.filter,
            ...accountIds,
          ].join("/")}
          scope={listScope}
          browser={{
            query: destination.q ?? "",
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
          }}
        />
      )}
    </View>
  );
}
