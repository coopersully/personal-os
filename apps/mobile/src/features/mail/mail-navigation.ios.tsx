import { Host, Menu, RNHostView, Toggle } from "@expo/ui/swift-ui";
import { accessibilityLabel, menuActionDismissBehavior } from "@expo/ui/swift-ui/modifiers";
import { router, Stack, usePathname } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassButton } from "../../components/glass-button";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
import { useSettingsResource } from "../settings/data";
import { AccountMenuLabel } from "./account-menu-picture.ios";
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { type ConversationFolder, conversationFolders, InboxControls } from "./inbox-controls";

export function MailNavigation() {
  const { owner } = useMail();
  return <MailPages key={owner} />;
}

function MailPages() {
  const theme = useTheme();
  const accent = workspaceColor(theme, "mail");
  const insets = useSafeAreaInsets();
  const inInbox = usePathname() === "/mail";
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
  function menuLabel(label: string) {
    return (
      <RNHostView matchContents>
        <View style={{ minHeight: 40, justifyContent: "center" }}>
          <Text
            numberOfLines={1}
            style={{ fontSize: 14, fontWeight: "600", color: theme.secondary }}
          >
            {label}
          </Text>
        </View>
      </RNHostView>
    );
  }
  const heading = (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        columnGap: 4,
      }}
    >
      <Host matchContents ignoreSafeArea="all">
        <Menu
          label={menuLabel(conversationFolders[folder])}
          modifiers={[
            accessibilityLabel(`${conversationFolders[folder]}, choose conversation view`),
          ]}
        >
          {(Object.keys(conversationFolders) as ConversationFolder[]).map((key) => (
            <Toggle
              key={key}
              label={conversationFolders[key]}
              isOn={folder === key}
              onIsOnChange={() => setFolder(key)}
            />
          ))}
        </Menu>
      </Host>
      <Text style={{ fontSize: 13, color: theme.secondary }}>Across</Text>
      <Host matchContents style={{ flexShrink: 1, maxWidth: "100%" }} ignoreSafeArea="all">
        <Menu label={menuLabel(title)} modifiers={[accessibilityLabel(`${title}, choose inboxes`)]}>
          <Toggle
            label="All Inboxes"
            isOn={all}
            onIsOnChange={(checked) => setExcluded(checked ? [] : accounts.map((a) => a.accountId))}
          />
          {accounts.map((a) => (
            <Toggle
              key={a.accountId}
              modifiers={[accessibilityLabel(inboxName(a)), menuActionDismissBehavior("disabled")]}
              isOn={!excluded.includes(a.accountId)}
              onIsOnChange={(v) => toggle(a.accountId, v)}
            >
              <AccountMenuLabel
                name={inboxName(a)}
                url={connectors.data?.find((c) => c.id === a.accountId)?.avatarUrl}
              />
            </Toggle>
          ))}
        </Menu>
      </Host>
    </View>
  );
  const tab = (label: string, selectedTab: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: selectedTab }}
      onPress={onPress}
      style={{ width: 88, height: 52, alignItems: "center", justifyContent: "center" }}
    >
      <Icon
        name={label === "Decisions" ? "views" : "inbox"}
        filled={selectedTab}
        size={22}
        color={selectedTab ? accent : theme.secondary}
      />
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
          <GlassSurface style={{ borderRadius: 28, padding: 2, flexDirection: "row" }}>
            {tab("Inbox", inInbox, () => router.navigate("/mail"))}
            {tab("Decisions", !inInbox, () => router.navigate("/mail/review"))}
          </GlassSurface>
          <View pointerEvents="none" style={{ flex: 1 }} />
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
