import { router, Stack, usePathname } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassButton } from "../../components/glass-button";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
import { useMailQueue } from "../decisions/mail-queue";
import { useSettingsResource } from "../settings/data";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { MailFilterMenu } from "./filter-menu.ios";
import { type ConversationFolder, conversationFolders, InboxControls } from "./inbox-controls";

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
  const accent = workspaceColor(theme, "mail");
  const insets = useSafeAreaInsets();
  const queue = useMailQueue(useMail());
  const pending = queue.deferrals.data ? queue.rows.length : 0;
  const path = usePathname();
  const { data: accounts = [] } = useMailAccounts();
  const [folder, setFolder] = useState<ConversationFolder>("inbox");
  const connectors = useSettingsResource("connectors", (api) => api.listConnectors(), true, true);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [composeFrom, setComposeFrom] = useState<string | null>(null);
  const inboxName = (account: (typeof accounts)[number]) =>
    accounts.some((other) => other.accountId !== account.accountId && other.label === account.label)
      ? (account.email ?? account.label)
      : account.label;
  const selected = accounts.filter((a) => !excluded.includes(a.accountId));
  const all = selected.length === accounts.length;
  const title = all
    ? "All Inboxes"
    : selected.length === 1 && selected[0]
      ? inboxName(selected[0])
      : selected.length
        ? `${selected.length} Inboxes`
        : "No Inboxes";
  const sender = (selected[0] ?? accounts[0])?.accountId;
  const toggle = (id: string, checked: boolean) =>
    setExcluded((ids) => (checked ? ids.filter((i) => i !== id) : [...new Set([...ids, id])]));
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
      <Text style={{ fontSize: 13, color: theme.secondary }}>Across</Text>
      <MailFilterMenu
        accounts
        title={title}
        choices={[
          {
            id: "all-inboxes",
            icon: "inbox",
            name: "All Inboxes",
            checked: all,
            toggle: () => setExcluded(all ? accounts.map((a) => a.accountId) : []),
          },
          ...accounts.map((a) => ({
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
  const tab = (label: string, selectedTab: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={
        label === "Decisions" && pending ? `Decisions, ${pending} pending` : label
      }
      accessibilityState={{ selected: selectedTab }}
      onPress={onPress}
      style={{ flex: 1, height: 52, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ alignItems: "center" }}>
        <Icon
          name={label === "Decisions" ? "hand" : label === "Agent Chat" ? "comment" : "inbox"}
          filled={selectedTab}
          size={22}
          color={selectedTab ? accent : theme.secondary}
        />
        {label === "Decisions" && pending > 0 && (
          <View
            style={{
              position: "absolute",
              left: 16,
              top: -4,
              minWidth: 16,
              paddingHorizontal: 3,
              height: 16,
              borderRadius: 8,
              backgroundColor: theme.mail,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <Text
              allowFontScaling={false}
              style={{ fontSize: 10, fontWeight: "700", color: theme.white }}
            >
              {pending > 99 ? "99+" : pending}
            </Text>
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        style={{ color: selectedTab ? accent : theme.secondary, fontSize: 12 }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <InboxControls.Provider
      value={{
        accountIds: all ? undefined : selected.map((a) => a.accountId),
        title,
        heading,
        scope,
      }}
    >
      <View style={{ flex: 1 }}>
        <Stack screenOptions={{ headerShown: false, animation: "none" }} />
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: 18,
            right: 18,
            bottom: Math.max(insets.bottom, 12),
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <GlassSurface
            style={{ borderRadius: 28, padding: 2, flexDirection: "row", flex: 1, maxWidth: 268 }}
          >
            {tab("Inbox", path === "/mail", () => router.navigate("/mail"))}
            {tab("Decisions", path === "/mail/review", () => router.navigate("/mail/review"))}
            {tab("Agent Chat", path === "/mail/chat", () => router.navigate("/mail/chat"))}
          </GlassSurface>
          <View pointerEvents="none" style={{ flexGrow: 0, minWidth: 8, marginLeft: "auto" }} />
          <GlassButton
            icon="add"
            size="floating"
            label="New message"
            tint={accent}
            disabled={!sender}
            onPress={() => sender && setComposeFrom(sender)}
          />
        </View>
        {composeFrom && (
          <MailComposer start={newStart(composeFrom)} close={() => setComposeFrom(null)} />
        )}
      </View>
    </InboxControls.Provider>
  );
}
