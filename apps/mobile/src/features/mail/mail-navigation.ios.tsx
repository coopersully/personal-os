import { router, usePathname } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { RoundButton } from "../../components/round-button";
import { Dock, DockInsets } from "../../components/workspace-dock";
import { WorkspaceTabs } from "../../components/workspace-tabs";
import { useMailDecisionCount } from "../decisions/mail-asking";
import { useSettingsResource } from "../settings/data";
import { useBarPages } from "./bar-pages";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { InboxControls, mailViews } from "./inbox-controls";
import type { MailScope } from "./logic";

/** The views that are folders of their own. Every other choice narrows the inbox. */
const folders = [
  "unread",
  "starred",
  "snoozed",
  "sent",
  "drafts",
  "archive",
  "spam",
  "trash",
] as const;

/** Pages a new message goes back to. */
const returnable = ["/mail", "/mail/sorted", "/mail/review", "/mail/chat"] as const;

export function MailNavigation() {
  const { owner } = useMail();
  return <MailPages key={owner} />;
}

function MailPages() {
  const { agent, settled, count: pending } = useMailDecisionCount();
  const installed = agent.active;
  const mail = useMail();
  const path = usePathname();
  const bar = useBarPages(mail.owner, settled, {
    chat: installed,
    decisions: installed || pending > 0,
  });
  const accountQuery = useMailAccounts();
  const accounts = accountQuery.data ?? [];
  const [chosen, setChosen] = useState("all");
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
  const previous = useRef<(typeof returnable)[number]>("/mail");
  useEffect(() => {
    const page = returnable.find((known) => known === path);
    if (page) previous.current = page;
  }, [path]);
  const sender = accounts[0]?.accountId;
  useEffect(() => {
    if (path === "/mail/compose" && !sender && (accountQuery.isSuccess || accountQuery.isError)) {
      router.replace(previous.current);
    }
  }, [path, sender, accountQuery.isSuccess, accountQuery.isError]);
  const scheduled = accounts.flatMap((account) =>
    account.mailboxes
      .filter((mailbox) => /^(?:.*[/])?scheduled(?: messages)?$/i.test(mailbox.name))
      .map((mailbox) => mailbox.id),
  );
  const views = mailViews.filter((view) => view.id !== "scheduled" || scheduled.length > 0);
  const scope: MailScope =
    chosen === "scheduled"
      ? { kind: chosen, mailboxIds: scheduled }
      : { kind: folders.find((kind) => kind === chosen) ?? "inbox" };
  return (
    <InboxControls.Provider
      value={{
        views,
        chosen,
        choose: setChosen,
        photos,
        swipe: { left: prefs?.swipeLeft ?? "archive", right: prefs?.swipeRight ?? "unread" },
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
