import { QueryClientContext } from "@tanstack/react-query";
import { router, usePathname } from "expo-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { RoundButton } from "../../components/round-button";
import { Dock, DockInsets } from "../../components/workspace-dock";
import { WorkspaceTabs } from "../../components/workspace-tabs";
import { byDisplayName } from "../../lib/display-order";
import { useTheme } from "../../theme";
import { useMailDecisionCount } from "../decisions/mail-asking";
import { useSettingsResource } from "../settings/data";
import { inboxName } from "./account-identity";
import { useBarPages } from "./bar-pages";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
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

/** Pages a new message goes back to. */
const returnable = ["/mail", "/mail/sorted", "/mail/review", "/mail/chat"] as const;

export function MailNavigation() {
  const { owner } = useMail();
  return <MailPages key={owner} />;
}

function MailPages() {
  const theme = useTheme();

  const { agent, settled, count: pending } = useMailDecisionCount();
  const installed = agent.active;
  const mail = useMail();
  const client = useContext(QueryClientContext);
  const path = usePathname();
  const bar = useBarPages(mail.owner, settled, {
    chat: installed,
    decisions: installed || pending > 0,
  });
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
  // Choosing All inboxes or deliberately rechecking the final inbox follows new accounts. Keep a
  // subset by ID even if a temporary disconnect makes it equal to every visible inbox.
  const [chosen, setChosen] = useState<string[]>();
  const changeInboxes = (ids: string[] | undefined) => {
    clearInboxSearch(client, mail.owner, mail.epoch);
    router.setParams({ mailSearch: "" });
    setChosen(ids);
  };
  const previous = useRef<(typeof returnable)[number]>("/mail");
  useEffect(() => {
    const page = returnable.find((known) => known === path);
    if (page) previous.current = page;
  }, [path]);
  const name = (account: (typeof accounts)[number]) => inboxName(accounts, account);
  const all = chosen === undefined;
  const selected = accounts.filter((a) => !chosen || chosen.includes(a.accountId));
  const missing = chosen !== undefined && selected.length !== chosen.length;
  const title = missing
    ? "inbox unavailable"
    : all
      ? "all inboxes"
      : selected.length === 1 && selected[0]
        ? name(selected[0])
        : selected.length
          ? `${selected.length} inboxes`
          : "no inboxes";
  const sender = missing ? undefined : selected[0]?.accountId;
  useEffect(() => {
    if (path === "/mail/compose" && !sender && (accountQuery.isSuccess || accountQuery.isError)) {
      router.replace(previous.current);
    }
  }, [path, sender, accountQuery.isSuccess, accountQuery.isError]);
  const toggle = (id: string) => {
    const current = selected.map((account) => account.accountId);
    const next = current.includes(id) ? current.filter((key) => key !== id) : [...current, id];
    changeInboxes(!missing && next.length === accounts.length ? undefined : next);
  };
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
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.4}
        style={{ fontSize: 14, fontWeight: "600", color: theme.secondary }}
      >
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
            toggle: () => changeInboxes(all ? [] : undefined),
          },
          ...byDisplayName(accounts, name).map((a) => ({
            id: a.accountId,
            icon: "profile" as const,
            name: name(a),
            photo: connectors.data?.find((c) => c.id === a.accountId)?.avatarUrl,
            checked: all || !!chosen?.includes(a.accountId),
            toggle: () => toggle(a.accountId),
          })),
        ]}
      />
    </View>
  );
  return (
    <InboxControls.Provider
      value={{
        accountIds: missing ? [] : chosen,
        unavailable: missing,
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
        whole: () => {
          setFolder("inbox");
          setChosen(undefined);
        },
      }}
    >
      <DockInsets>
        <WorkspaceTabs workspace="mail" />
        {path !== "/mail/chat" && returnable.some((page) => page === path) && (
          <RoundButton
            icon="edit"
            workspace="mail"
            label="New message"
            disabled={!sender}
            onPress={() => router.navigate("/mail/compose")}
          />
        )}
      </DockInsets>
      {path.split("/")[1] === "mail" && (
        <Dock
          agentPages={bar.chat}
          // The page stays in the bar while it is open, so its last answer doesn't take it away.
          asking={bar.decisions || path === "/mail/review"}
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
