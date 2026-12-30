import type { CalendarAccount } from "@personal-os/api-client";
import { connectICloudInputSchema } from "@personal-os/domain";
import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chevron } from "../../components/chevron";
import { useRepairFromAlert } from "../../components/connection-repair";
import { formRow } from "../../components/forms/form-row";
import { SectionFootnote, SectionNote } from "../../components/forms/section-content";
import { showInvalid } from "../../components/forms/show-invalid";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { Screen } from "../../components/screen";
import { SettingDetail, SettingLabel, SettingValue } from "../../components/settings-row-content";
import { SheetHeader } from "../../components/sheet-header";
import { relativeTime } from "../../components/when";
import { byDisplayName } from "../../lib/display-order";
import { useWorkspaceAccess } from "../../navigation/access";
import { wordLabel } from "../../presentation-words";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { SearchableChoice } from "../tasks/searchable-choice";
import { Action, confirm, Field, FormBody, Section, State, ToggleRow } from "../tasks/ui";
import { AccountAvatar } from "./account-avatar";
import {
  useAccountsChanged,
  useSettingsAction,
  useSettingsRefresh,
  useSettingsResource,
} from "./data";
import { ImapConnectForm } from "./imap-connect-form";
import { openOutside } from "./open-outside";
import { ProviderMark } from "./provider-mark";
import { SettingsActionRow, SettingsDetailRow, SettingsIdentity } from "./settings-row";
export function ConnectionsSettingsScreen() {
  const { state, session } = useAuth();
  // These are Mail, Calendar and X accounts; a limited account connects agents and banks elsewhere.
  if (!useWorkspaceAccess().full) return <Redirect href="/settings/agents" />;
  return state.user ? <Connections key={`${state.user.id}:${session.epoch()}`} /> : null;
}
export function ConnectionAccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, session } = useAuth();
  if (!useWorkspaceAccess().full) return <Redirect href="/settings/agents" />;
  return state.user ? (
    <Connections key={`${state.user.id}:${session.epoch()}:${id}`} detailId={id} />
  ) : null;
}
function Connections({ detailId }: { detailId?: string } = {}) {
  const t = useTheme();
  const action = useSettingsAction();
  const { state, session } = useAuth();
  const ownerKey = ["settings", state.user?.id, session.epoch()];
  const accounts = useSettingsResource("connectors", (api) => api.listConnectors());
  const x = useSettingsResource("x-account", (api) => api.getXBookmarkAccount());
  const folders = useSettingsResource("x-folders", (api) => api.listXBookmarkFolders(), !!x.data);
  const accountsChanged = useAccountsChanged(accounts.data);
  const [googleSetup, setGoogleSetup] = useState(false);
  const [icloud, setIcloud] = useState(false);
  /** The address to prefill, or null while the mailbox sheet is closed. */
  const [imap, setImap] = useState<string | null>(null);
  const [reconnectIcloud, setReconnectIcloud] = useState<CalendarAccount | null>(null);
  const [mail, setMail] = useState(true);
  const [calendar, setCalendar] = useState(true);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        void accounts.refetch();
        void x.refetch();
        if (x.data) void folders.refetch();
      }
    });
    return () => listener.remove();
  }, [accounts.refetch, x.refetch, folders.refetch, x.data]);
  const google = (account?: CalendarAccount) =>
    confirm(
      "Continue in browser?",
      "Allow access in your browser, then come back to nohmi from there. The account connects once you do.",
      () =>
        void action.run(
          async (api) => {
            const services = account
              ? [
                  ...(account.mailEnabled ? ["mail" as const] : []),
                  ...(account.calendarEnabled ? ["calendar" as const] : []),
                ]
              : [...(mail ? ["mail" as const] : []), ...(calendar ? ["calendar" as const] : [])];
            const url = await api.getGoogleAuthorizationUrl({
              ...(account ? { accountId: account.id } : {}),
              returnTo: "/settings?section=connections",
              services,
            });
            await openOutside(url);
          },
          { unseen: "Browser opened. Come back to nohmi from there to finish." },
        ),
    );
  const detail = detailId ? accounts.data?.find((account) => account.id === detailId) : undefined;
  const reconnect = (account: CalendarAccount) => {
    if (account.provider === "google") google(account);
    if (account.provider === "icloud") {
      setReconnectIcloud(account);
      setIcloud(true);
    }
    if (account.provider === "imap") setImap(account.email ?? "");
  };
  useRepairFromAlert(detail && (() => reconnect(detail)));
  const { refresh } = useSettingsRefresh(
    [
      [...ownerKey, "connectors"],
      [...ownerKey, "x-account"],
      ...(x.data ? [[...ownerKey, "x-folders"]] : []),
    ],
    [accounts.refetch, x.refetch, ...(x.data ? [folders.refetch] : [])],
    "Connections refreshed",
  );
  return (
    <Screen onRefresh={refresh}>
      {detailId && (
        <Stack.Screen
          options={{
            title: accounts.data?.find((account) => account.id === detailId)?.label || "Account",
          }}
        />
      )}
      {detailId && accounts.data && !accounts.data.some((account) => account.id === detailId) && (
        <State empty="This connection is no longer available." />
      )}
      {!accounts.data && (
        <State loading={accounts.isPending} retry={() => void accounts.refetch()} />
      )}
      {!detailId ? (
        <Section title="Accounts">
          {accounts.data?.length === 0 && <State empty="No connected accounts." />}
          {byDisplayName(
            accounts.data,
            (account) => account.label || account.email || account.provider,
          ).map((account) => (
            <View key={account.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Account ${account.label}, ${account.email ?? account.provider}`}
                onPress={() =>
                  router.push({
                    pathname: "/settings/connections/account",
                    params: { id: account.id },
                  })
                }
                style={({ pressed }) => [formRow, { opacity: pressed ? 0.6 : 1 }]}
              >
                <AccountAvatar
                  url={account.avatarUrl}
                  name={account.label || account.email || account.provider}
                />
                <View style={{ flex: 1, gap: 4 }}>
                  <SettingLabel style={{ flex: 0, fontWeight: "600" }}>
                    {account.label || (account.provider === "google" ? "Google" : "iCloud")}
                  </SettingLabel>
                  {/* One line, so the status beside it never pushes a letter onto its own. */}
                  <SettingDetail numberOfLines={1} ellipsizeMode="middle">
                    {account.email ?? account.provider}
                  </SettingDetail>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    {account.mailEnabled && (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Icon name="mail" color={t.secondary} size={14} />
                        <SettingDetail style={{ fontSize: 13 }}>Mail</SettingDetail>
                      </View>
                    )}
                    {account.calendarEnabled && (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <Icon name="calendar" color={t.secondary} size={14} />
                        <SettingDetail style={{ fontSize: 13 }}>Calendar</SettingDetail>
                      </View>
                    )}
                    {!account.mailEnabled && !account.calendarEnabled && (
                      <SettingDetail style={{ fontSize: 13 }}>No services enabled</SettingDetail>
                    )}
                  </View>
                </View>
                <SettingValue
                  style={{
                    fontSize: 13,
                    maxWidth: "30%",
                    ...(account.health.state === "ready" ? {} : { color: t.warning }),
                  }}
                >
                  {account.health.state === "ready" ? "Connected" : "Needs attention"}
                </SettingValue>
                <Chevron />
              </Pressable>
            </View>
          ))}
        </Section>
      ) : (
        accounts.data
          ?.filter((account) => account.id === detailId)
          .map((account) => (
            <View key={account.id}>
              <Section>
                <SettingsIdentity
                  name={account.label || account.email || account.provider}
                  detail={account.email ?? account.provider}
                  leading={
                    <AccountAvatar
                      url={account.avatarUrl}
                      name={account.label || account.email || account.provider}
                    />
                  }
                />
              </Section>
              <Section title="Connection">
                <SettingsDetailRow
                  label="Status"
                  value={
                    account.health.state === "ready"
                      ? "Connected"
                      : account.health.state === "syncing"
                        ? "Syncing"
                        : account.health.state === "retrying"
                          ? "Retrying"
                          : "Needs attention"
                  }
                  icon={account.health.state === "ready" ? "check" : "attention"}
                  attention={account.health.state !== "ready"}
                />
                <SettingsDetailRow
                  label="Last synced"
                  value={account.lastSyncedAt ? relativeTime(account.lastSyncedAt) : "Never"}
                  icon="clock"
                />
                {account.health.message && (
                  <SectionNote warning={account.health.state !== "ready"}>
                    {account.health.message}
                  </SectionNote>
                )}
              </Section>
              <Section title="Services">
                <SettingsDetailRow
                  label="Mail"
                  value={account.mailEnabled ? "Enabled" : "Not enabled"}
                  icon="mail"
                />
                <SettingsDetailRow
                  label="Calendar"
                  value={account.calendarEnabled ? "Enabled" : "Not enabled"}
                  icon="calendar"
                />
                {!account.mailEnabled && !account.calendarEnabled && (
                  <SectionNote>No services enabled</SectionNote>
                )}
                {Object.entries(account.capabilities ?? {}).map(([service, capability]) => (
                  <SettingsDetailRow
                    key={service}
                    label={`${wordLabel(service)} status`}
                    value={wordLabel(capability.health.state)}
                    attention={capability.health.state !== "ready"}
                  />
                ))}
              </Section>
              <Section title="Account actions">
                <SettingsActionRow
                  label="Sync now"
                  icon="refresh"
                  disabled={action.pending || account.syncStatus === "syncing"}
                  onPress={() =>
                    void action.run(
                      async (api) => {
                        const result = await api.syncConnector(account.id);
                        accountsChanged();
                        await accounts.refetch();
                        return result;
                      },
                      (result) =>
                        result.pending
                          ? "Sync requested. Check account status for completion."
                          : `Sync confirmed: ${result.changed} changes.`,
                    )
                  }
                />
                {account.provider === "google" && (
                  <SettingsActionRow
                    label="Reconnect in browser"
                    icon="profile"
                    disabled={action.pending}
                    onPress={() => reconnect(account)}
                  />
                )}
                {account.provider === "icloud" && (
                  <SettingsActionRow
                    label="Update iCloud credentials"
                    icon="profile"
                    disabled={action.pending}
                    onPress={() => reconnect(account)}
                  />
                )}
                {account.provider === "imap" && (
                  <SettingsActionRow
                    label="Update mailbox password"
                    icon="profile"
                    disabled={action.pending}
                    onPress={() => reconnect(account)}
                  />
                )}
              </Section>
              <Section>
                <SettingsActionRow
                  label="Disconnect account"
                  icon="disconnected"
                  destructive
                  disabled={action.pending}
                  onPress={() =>
                    confirm(
                      `Disconnect ${account.label}?`,
                      "This removes the account connection. Its mail and calendar will stop syncing.",
                      () =>
                        void action.run(async (api) => {
                          await api.deleteConnector(account.id);
                          await accounts.refetch();
                        }, "Account disconnected"),
                      true,
                    )
                  }
                />
              </Section>
            </View>
          ))
      )}
      {!detailId && (
        <>
          <Section title="Add account">
            <SettingsActionRow
              leading={<ProviderMark brand="google" decorative />}
              label="Connect Google"
              disabled={action.pending}
              onPress={() => setGoogleSetup(true)}
            />
            <SettingsActionRow
              leading={<ProviderMark brand="icloud" decorative />}
              label="Connect iCloud"
              disabled={action.pending}
              onPress={() => {
                setReconnectIcloud(null);
                setIcloud(true);
              }}
            />
            <SettingsActionRow
              leading={<Icon name="mail" size={24} color={t.ink} />}
              label="Connect other mailbox"
              disabled={action.pending}
              onPress={() => setImap("")}
            />
          </Section>
          <Section title="X bookmarks">
            {x.isPending ? (
              <State loading />
            ) : x.isError ? (
              <State retry={() => void x.refetch()} />
            ) : x.data ? (
              <>
                <SectionNote ink>
                  @{x.data.username} · {x.data.syncStatus}
                </SectionNote>
                {x.data.syncError && <SectionNote warning>{x.data.syncError}</SectionNote>}
                <SearchableChoice
                  label="Bookmark folder"
                  value={x.data.selectedFolderId ?? ""}
                  options={[
                    ...(x.data.selectedFolderId &&
                    !(folders.data ?? []).some(
                      (folder) => folder.remoteFolderId === x.data?.selectedFolderId,
                    )
                      ? [
                          {
                            value: x.data.selectedFolderId,
                            label: x.data.selectedFolderName ?? "Unavailable folder",
                          },
                        ]
                      : []),
                    ...(folders.data ?? []).map((folder) => ({
                      value: folder.remoteFolderId,
                      label: folder.name,
                    })),
                  ]}
                  disabled={action.pending || folders.isError || folders.isPending}
                  onChange={(value) =>
                    void action.run(async (api) => {
                      await api.selectXBookmarkFolder(value);
                      await x.refetch();
                    }, "Bookmark folder selected")
                  }
                />
                {folders.isError && (
                  <Action label="Retry loading folders" onPress={() => void folders.refetch()} />
                )}
                <Action
                  label="Sync bookmarks"
                  disabled={
                    action.pending || x.data.syncStatus === "syncing" || !x.data.selectedFolderId
                  }
                  onPress={() =>
                    void action.run(
                      async (api) => {
                        const changed = await api.syncXBookmarks();
                        await x.refetch();
                        return changed;
                      },
                      (changed) => `Bookmark sync confirmed: ${changed} changes.`,
                    )
                  }
                />
                <Action
                  label="Disconnect X"
                  destructive
                  disabled={action.pending}
                  onPress={() =>
                    confirm(
                      "Disconnect X?",
                      "Bookmark syncing will stop.",
                      () =>
                        void action.run(async (api) => {
                          await api.deleteXBookmarkAccount();
                          await x.refetch();
                        }, "X disconnected"),
                      true,
                    )
                  }
                />
              </>
            ) : (
              <SectionNote>No X account connected.</SectionNote>
            )}
            <SettingsActionRow
              leading={<ProviderMark brand="x" decorative />}
              label={x.data ? "Reconnect X in browser" : "Connect X in browser"}
              disabled={action.pending}
              onPress={() =>
                confirm(
                  "Continue in browser?",
                  "Allow access in your browser, then come back to nohmi from there. The account connects once you do.",
                  () =>
                    void action.run(
                      async (api) => openOutside(await api.getXBookmarkAuthorizationUrl()),
                      { unseen: "Browser opened. Return to nohmi to check the connection." },
                    ),
                )
              }
            />
          </Section>
        </>
      )}
      {googleSetup && (
        <Modal
          visible
          animationType="slide"
          presentationStyle="pageSheet"
          allowSwipeDismissal={false}
          onRequestClose={() => {
            if (!action.pending) setGoogleSetup(false);
          }}
        >
          <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: t.canvas }}>
            <SheetHeader
              title="Connect Google"
              label="Close"
              onClose={() => {
                if (!action.pending) setGoogleSetup(false);
              }}
            />
            <FormBody>
              <Section>
                <SettingsIdentity
                  leading={<ProviderMark brand="google" decorative />}
                  name="Google"
                  detail="Choose the services to authorize in your browser."
                />
                <ToggleRow
                  icon="mail"
                  label="Mail"
                  value={mail}
                  onChange={setMail}
                  disabled={action.pending}
                />
                <ToggleRow
                  icon="calendar"
                  label="Calendar"
                  value={calendar}
                  onChange={setCalendar}
                  disabled={action.pending}
                />
                <SettingsActionRow
                  label="Continue in browser"
                  icon="send"
                  disabled={action.pending || (!mail && !calendar)}
                  onPress={() => google()}
                />
              </Section>
            </FormBody>
          </SafeAreaView>
        </Modal>
      )}
      {icloud && (
        <ICloudForm
          mail={reconnectIcloud?.mailEnabled ?? mail}
          calendar={reconnectIcloud?.calendarEnabled ?? calendar}
          initialEmail={reconnectIcloud?.email ?? ""}
          onClose={() => setIcloud(false)}
          onConnected={() => {
            setIcloud(false);
            void accounts.refetch();
          }}
        />
      )}
      {imap !== null && (
        <ImapConnectForm
          initialEmail={imap}
          onClose={() => setImap(null)}
          onConnected={() => {
            setImap(null);
            void accounts.refetch();
          }}
        />
      )}
    </Screen>
  );
}
function ICloudForm({
  mail,
  calendar,
  initialEmail,
  onClose,
  onConnected,
}: {
  mail: boolean;
  calendar: boolean;
  initialEmail: string;
  onClose: () => void;
  onConnected: () => void;
}) {
  const t = useTheme();
  const action = useSettingsAction();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [useMail, setUseMail] = useState(mail);
  const [useCalendar, setUseCalendar] = useState(calendar);
  const close = () => {
    if (action.pending) return;
    if (email || password)
      confirm("Discard iCloud setup?", "Your unsaved credentials will be cleared.", () => {
        setPassword("");
        onClose();
      });
    else onClose();
  };
  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={false}
      onRequestClose={close}
    >
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader
          title="Connect iCloud"
          label={email || password ? "Cancel" : "Close"}
          onClose={close}
        />
        <FormBody>
          <Section>
            <SettingsIdentity
              leading={<ProviderMark brand="icloud" decorative />}
              name="iCloud"
              detail="Connect with your Apple Account and an app-specific password."
            />
            <Field
              icon="mail"
              label="Apple Account"
              placeholder="alex@icloud.com"
              keyboardType="email-address"
              autoCapitalize="none"
              value={email}
              onChangeText={setEmail}
              editable={!action.pending}
            />
            <Field
              label="App-specific password"
              placeholder="abcd-efgh-ijkl-mnop"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              value={password}
              onChangeText={setPassword}
              editable={!action.pending}
            />
            <ToggleRow
              icon="mail"
              label="Mail"
              value={useMail}
              onChange={setUseMail}
              disabled={action.pending}
            />
            <ToggleRow
              icon="calendar"
              label="Calendar"
              value={useCalendar}
              onChange={setUseCalendar}
              disabled={action.pending}
            />
            <Action
              label="Connect account"
              disabled={action.pending || !email || !password || (!useMail && !useCalendar)}
              onPress={() => {
                const parsed = connectICloudInputSchema.safeParse({
                  email,
                  appSpecificPassword: password,
                  mail: useMail,
                  calendar: useCalendar,
                });
                if (!parsed.success) {
                  showInvalid(
                    parsed.error,
                    { email: "Apple Account", appSpecificPassword: "App-specific password" },
                    "Check your iCloud credentials.",
                  );
                  return;
                }
                void action
                  .run((api) => api.connectICloud(parsed.data), "iCloud connection confirmed")
                  .then((result) => {
                    if (result.ok) {
                      setPassword("");
                      onConnected();
                    }
                  });
              }}
            />
          </Section>
          <SectionFootnote>
            Use an app-specific password created in your Apple Account. Your password stays only in
            this form until submitted.
          </SectionFootnote>
        </FormBody>
      </SafeAreaView>
    </Modal>
  );
}
