import { mailThreadSummarySchema } from "@personal-os/domain";
import { useRendererLocation, useRendererNavigate } from "@personal-os/web/expo-host";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Text, View } from "react-native";
import { spacing, useTheme } from "../../theme";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { inboxScope, type MailScope, mailboxLabel, sortMailboxes } from "./logic";
import { MailboxesScreen } from "./mailboxes";
import { MailThreadList } from "./thread-list";

export function BrowserMailWorkspace() {
  const t = useTheme();
  const { search } = useRendererLocation(),
    navigate = useRendererNavigate();
  const { api, owner } = useMail();
  const accounts = useMailAccounts();
  const p = new URLSearchParams(search);
  const accountIds = p.getAll("account");
  const folderId = p.get("mailbox");
  const threadId = p.get("thread");
  const selected = useQuery({
    queryKey: ["mail", owner, "selected-summary", threadId],
    enabled: !!owner && !!threadId,
    queryFn: async () => mailThreadSummarySchema.parse(await api.getMailThread(threadId ?? "")),
    gcTime: 0,
    retry: false,
  });
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(search);
    for (const [key, value] of Object.entries(changes)) {
      next.delete(key);
      if (value) next.set(key, value);
    }
    navigate(next.size ? `/mail?${next}` : "/mail");
  };
  const folders = (accounts.data ?? []).flatMap((a) =>
    sortMailboxes(a.mailboxes).map((m) => ({ id: m.id, name: mailboxLabel(m), account: a })),
  );
  const folder = folders.find((m) => m.id === folderId);
  const view = p.get("view");
  const scope: MailScope = folderId
    ? {
        kind: "mailbox",
        mailboxId: folderId,
        title: folder?.name ?? "Mailbox",
        account: folder?.account.label ?? "",
      }
    : view === "snoozed" || view === "starred" || view === "sent"
      ? { kind: view }
      : p.get("unread") === "1"
        ? { kind: "unread" }
        : inboxScope;
  const options = folders.filter(
    (m) => !accountIds.length || accountIds.includes(m.account.accountId),
  );
  const sender =
    folder?.account.accountId ??
    (folderId
      ? undefined
      : accounts.data?.find((a) => !accountIds.length || accountIds.includes(a.accountId))
          ?.accountId);
  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: t.canvas }}>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <label className="sr-only" htmlFor="expo-mail-folder">
          Mailbox folder
        </label>
        <select
          id="expo-mail-folder"
          className="max-w-full rounded-md border bg-background p-2 text-sm"
          value={folderId ?? (view === "drafts" ? "drafts" : scope.kind)}
          onChange={(e) =>
            update({
              mailbox: options.some((m) => m.id === e.target.value) ? e.target.value : null,
              view: ["snoozed", "starred", "sent", "drafts"].includes(e.target.value)
                ? e.target.value
                : null,
              unread: e.target.value === "unread" ? "1" : null,
              thread: null,
            })
          }
        >
          <option value="inbox">All inboxes</option>
          <option value="unread">Unread</option>
          <option value="starred">Starred</option>
          <option value="snoozed">Snoozed</option>
          <option value="sent">Sent</option>
          <option value="drafts">Drafts</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.account.label} · {m.name}
            </option>
          ))}
        </select>
        <a className="min-h-10 px-2 py-2 text-sm" href="/mail?managed=lists">
          Review lists
        </a>
        <button
          type="button"
          className="ml-auto min-h-10 px-2 text-sm text-muted-foreground"
          onClick={() => update({ layout: "desktop" })}
        >
          Desktop layout
        </button>
      </div>
      {threadId && selected.isPending && (
        <ActivityIndicator accessibilityLabel="Opening conversation" />
      )}
      {threadId && selected.isError && (
        <View style={{ paddingHorizontal: spacing.page }}>
          <Text style={{ color: t.secondary }}>Conversation unavailable.</Text>
          <button type="button" onClick={() => update({ thread: null })}>
            Return to mailbox
          </button>
        </View>
      )}
      {view === "drafts" ? (
        <>
          {sender && (
            <button
              type="button"
              className="self-end min-h-10 px-4 text-sm"
              onClick={() => update({ compose: "new" })}
            >
              New message
            </button>
          )}
          <MailboxesScreen draftsOnly accountIds={accountIds} search={p.get("q") ?? ""} />
          {sender && p.get("compose") === "new" && (
            <MailComposer start={newStart(sender)} close={() => update({ compose: null })} />
          )}
        </>
      ) : (
        <MailThreadList
          key={[scope.kind, folderId, ...accountIds].join("/")}
          scope={scope}
          browser={{
            query: p.get("q") ?? "",
            accountIds,
            thread: selected.data ?? null,
            open: (thread) => update({ thread }),
            writing: p.get("compose") === "new",
            compose: (open) => update({ compose: open ? "new" : null }),
            sender,
          }}
        />
      )}
    </View>
  );
}
