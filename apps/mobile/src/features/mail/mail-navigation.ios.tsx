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
import { MailComposer } from "./composer";
import { useMail, useMailAccounts } from "./data";
import { newStart } from "./draft-logic";
import { InboxControls } from "./inbox-controls";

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
  function inboxMenu(heading: boolean) {
    return (
      <Host
        style={heading ? { flex: 1, height: 46 } : { width: 88, height: 52 }}
        ignoreSafeArea="all"
      >
        <Menu
          modifiers={[accessibilityLabel(`${title}, choose inboxes`)]}
          label={
            <RNHostView matchContents>
              <View
                style={{
                  height: heading ? 46 : 52,
                  justifyContent: "center",
                  alignItems: heading ? "flex-start" : "center",
                  width: heading ? undefined : 88,
                }}
              >
                {!heading && <Icon name="inbox" size={22} color={accent} />}
                <Text
                  numberOfLines={1}
                  style={{
                    color: heading ? theme.ink : accent,
                    fontWeight: "600",
                    fontSize: heading ? 28 : 12,
                  }}
                >
                  {title} ⌄
                </Text>
              </View>
            </RNHostView>
          }
        >
          {accounts.map((a) => (
            <Toggle
              key={a.accountId}
              label={inboxName(a)}
              modifiers={[menuActionDismissBehavior("disabled")]}
              isOn={!excluded.includes(a.accountId)}
              onIsOnChange={(v) => toggle(a.accountId, v)}
            />
          ))}
        </Menu>
      </Host>
    );
  }
  const tab = (label: string, selectedTab: boolean, onPress: () => void) => (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: selectedTab }}
      onPress={onPress}
      style={{ width: 88, height: 52, alignItems: "center", justifyContent: "center" }}
    >
      <Icon
        name="inbox"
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
        heading: inboxMenu(true),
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
            {inInbox ? inboxMenu(false) : tab(title, false, () => router.navigate("/mail"))}
            {tab("Mailboxes", !inInbox, () => router.navigate("/mail/mailboxes"))}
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
