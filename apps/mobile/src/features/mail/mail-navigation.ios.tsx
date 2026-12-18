import { QueryClientContext } from "@tanstack/react-query";
import { router, usePathname } from "expo-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { Dock, DockInsets } from "../../components/workspace-dock";
import { WorkspaceTabs } from "../../components/workspace-tabs";
import { byDisplayName } from "../../lib/display-order";
import { useTheme } from "../../theme";
import { useMailQueue } from "../decisions/mail-queue";
import { useSettingsResource } from "../settings/data";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts, useMailUpkeep } from "./data";
import { newStart } from "./draft-logic";
import { MailFilterMenu } from "./filter-menu";
import { type ConversationFolder, conversationFolders, InboxControls } from "./inbox-controls";
import { clearInboxSearch } from "./private-search";

const folderIcons = {
  inbox: "inbox",
  snoozed: "clock",
  starred: "star",
  sent: "send",
  scheduled: "calendar",
  drafts: "edit",
  spam: "attention",
  trash: "trash",
  archive: "archive",
} as const;

export function MailNavigation() {
  const { owner } = useMail();
  return <MailPages key={owner} />;
}

function MailPages() {
  const theme = useTheme();

  const hosts = useMailUpkeep();
  const installed = hosts.data?.schedules.some((s) => s.state === "active") === true;
  const mail = useMail();
  const client = useContext(QueryClientContext);
  const queue = useMailQueue(mail, installed);
  const pending = queue.deferrals.data ? queue.rows.length : 0;
  const path = usePathname();
  const accountQuery = useMailAccounts();
  const accounts = accountQuery.data ?? [];
  const [folder, setFolder] = useState<ConversationFolder>("inbox");
  const connectors = useSettingsResource("connectors", (api) => api.listConnectors(), true, true);
  const workspace = useSettingsResource(
    "workspace-mail",
    (api) => api.getWorkspaceSettings("mail"),
    true,
    true,
  );
  const prefs = workspace.data?.workspace === "mail" ? workspace.data.preferences : undefined;
  const photos = useMemo(
    () =>
      new Map(
        (connectors.data ?? []).flatMap((c) =>
          c.email && c.avatarUrl?.startsWith("https://")
            ? [[c.email.trim().toLowerCase(), c.avatarUrl] as const]
            : [],
        ),
      ),
    [connectors.data],
  );
  const [excluded, setExcluded] = useState<string[]>([]);
  const changeInboxes = (change: Parameters<typeof setExcluded>[0]) => {
    clearInboxSearch(client, mail.owner, mail.epoch);
    router.setParams({ mailSearch: "" });
    setExcluded(change);
  };
  const previous = useRef<"/mail" | "/mail/review" | "/mail/chat">("/mail");
  useEffect(() => {
    if (path === "/mail" || path === "/mail/review" || path === "/mail/chat")
      previous.current = path;
  }, [path]);
  const inboxName = (account: (typeof accounts)[number]) =>
    accounts.some((other) => other.accountId !== account.accountId && other.label === account.label)
      ? (account.email ?? account.label)
      : account.label;
  const selected = accounts.filter((a) => !excluded.includes(a.accountId));
  const all = selected.length === accounts.length;
  const title = all
    ? "all inboxes"
    : selected.length === 1 && selected[0]
      ? inboxName(selected[0])
      : selected.length
        ? `${selected.length} inboxes`
        : "no inboxes";
  const sender = (selected[0] ?? accounts[0])?.accountId;
  useEffect(() => {
    if (path === "/mail/compose" && !sender && (accountQuery.isSuccess || accountQuery.isError)) {
      router.replace(previous.current);
    }
  }, [path, sender, accountQuery.isSuccess, accountQuery.isError]);
  const toggle = (id: string, checked: boolean) =>
    changeInboxes((ids) => (checked ? ids.filter((i) => i !== id) : [...new Set([...ids, id])]));
  const scope =
    folder === "scheduled"
      ? {
          kind: folder,
          mailboxIds: selected.flatMap((a) =>
            a.mailboxes
              .filter((m) => /^(?:.*[/])?scheduled(?: messages)?$/i.test(m.name))
              .map((m) => m.id),
          ),
        }
      : { kind: folder };
  const heading = (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",

        columnGap: 4,
      }}
    >
      <MailFilterMenu
        title={conversationFolders[folder]}
        choices={(Object.keys(conversationFolders) as ConversationFolder[]).map((key) => ({
          id: key,
          name: conversationFolders[key],
          icon: folderIcons[key],
          checked: folder === key,
          toggle: () => setFolder(key),
        }))}
      />
      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "600", color: theme.secondary }}>
        {selected.length === 1 && !all ? "in" : "across"}
      </Text>
      <MailFilterMenu
        accounts
        title={title}
        choices={[
          {
            id: "all-inboxes",
            icon: "inbox",
            name: "All inboxes",
            checked: all,
            toggle: () => changeInboxes(all ? accounts.map((a) => a.accountId) : []),
          },
          ...byDisplayName(accounts, inboxName).map((a) => ({
            id: a.accountId,
            icon: "profile" as const,
            name: inboxName(a),
            photo: connectors.data?.find((c) => c.id === a.accountId)?.avatarUrl,
            checked: !excluded.includes(a.accountId),
            toggle: () => toggle(a.accountId, excluded.includes(a.accountId)),
          })),
        ]}
      />
    </View>
  );
  return (
    <InboxControls.Provider
      value={{
        accountIds: all ? undefined : selected.map((a) => a.accountId),
        title,
        photos,
        swipe: { left: prefs?.swipeLeft ?? "archive", right: prefs?.swipeRight ?? "unread" },
        heading,
        compose:
          path === "/mail/compose" && sender ? (
            <MailComposer
              start={newStart(sender)}
              close={() => router.navigate(previous.current)}
            />
          ) : null,
        scope,
      }}
    >
      <DockInsets>
        <WorkspaceTabs workspace="mail" />
      </DockInsets>
      {path.split("/")[1] === "mail" && (
        <Dock
          hideDecisions={!installed}
          composeEnabled={!!sender}
          // Only a real ask earns a badge; an unread count is not one (brand kit, No hooks).
          badges={{ review: mailBadge(pending, "pending") }}
        />
      )}
    </InboxControls.Provider>
  );
}

function mailBadge(count: number, description: string) {
  return count > 0
    ? { value: count > 99 ? "99+" : String(count), label: `${count} ${description}` }
    : undefined;
}
