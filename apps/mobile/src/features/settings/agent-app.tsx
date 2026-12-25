import {
  type AgentAccessArea,
  type AgentAccessChoice,
  type AgentAccessLevel,
  agentAccessAreas,
  type ConnectedApp,
} from "@personal-os/domain";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { Field } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { relativeTime, shortDate } from "../../components/when";
import { useWorkspaceAccess } from "../../navigation/access";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { AccessRow, accessAreas } from "./access-row";
import { agentNames } from "./agent-activity";
import { nightPalette } from "./agents-night";
import { upkeepPath } from "./agents-overview";
import { AgentWires, oneAppWires, wiresHeight, wiresLabel } from "./agents-wires";
import { AppTile } from "./app-tile";
import {
  appTitle,
  connectPath,
  keyLine,
  levelOf,
  placeOf,
  reconnectKind,
  wiredAreas,
} from "./connected-apps";
import { useSettingsAction, useSettingsResource } from "./data";
import { useConnectedApps } from "./overview-data";
import { LoadState, PageBar, PageButton, PageFooter, PageNote, PhonePage } from "./phone-page";

const everyLevel: readonly AgentAccessLevel[] = ["off", "read", "change"];
const leave = () => (router.canGoBack() ? router.back() : router.replace("/settings/agents"));

export function AgentAppScreen() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const { state, session } = useAuth();
  const list = useConnectedApps();
  if (!state.user) return null;
  if (!list.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        <PageBar title="App" />
        <LoadState query={list} label="Loading app" />
      </PhonePage>
    );
  const app = list.data.find((item) => item.id === id);
  if (!app) return <Redirect href="/settings/agents" />;
  return <App key={`${state.user.id}:${session.epoch()}:${id}`} app={app} refetch={list.refetch} />;
}

/** One app or key: what it reaches, changed in place, what it runs and how to end it. */
function App({ app, refetch }: { app: ConnectedApp; refetch: () => Promise<unknown> }) {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const action = useSettingsAction();
  const [renaming, setRenaming] = useState(false);
  // The choice shows at once and gives way to the saved one, or to the old one if it failed.
  const [choice, setChoice] = useState<AgentAccessChoice>({});
  const policy = useSettingsResource(
    "agent-execution-policy",
    (api) => api.getExecutionPolicySettings(),
    access.full,
    true,
  );
  if (renaming && app.account)
    return (
      <Rename
        name={app.name}
        accountId={app.account.id}
        refetch={refetch}
        onDone={() => setRenaming(false)}
      />
    );
  const now = new Date();
  const shown: ConnectedApp = { ...app, access: { ...app.access, ...choice } };
  const isKey = app.kind === "key";
  const areas = wiredAreas.filter(access.includes);
  // Texting has a connector of its own, so it is listed only where an app already has it.
  const offered = agentAccessAreas.filter((area) =>
    app.allOrNothing
      ? app.access[area]
      : area === "texting"
        ? app.access.texting
        : area === "memory" || area === "today"
          ? access.full
          : access.includes(area),
  );

  const disconnect = () =>
    confirm(
      isKey ? `End the key “${app.name}”?` : `Disconnect ${app.name}?`,
      app.agents.length
        ? `It stops reaching nohmi right away. Its upkeep stops too: ${new Intl.ListFormat("en-US").format(app.agents.map((key) => agentNames[key]))}. You can connect it again.`
        : isKey
          ? "Whatever uses it stops reaching nohmi right away. It can’t be turned back on."
          : "It stops reaching nohmi right away. You can connect it again.",
      () =>
        void action
          .run(
            async (api) => {
              await api.disconnectAgent(app.id);
              await refetch();
            },
            `${app.name} is disconnected`,
            "Disconnecting…",
          )
          .then(({ ok }) => ok && leave()),
      true,
    );
  const change = async (area: AgentAccessArea, level: AgentAccessLevel) => {
    const next = { ...shown.access, [area]: level };
    // An app that reaches nothing is a disconnected one, so ask for that instead.
    if (Object.values(next).every((value) => value === "off")) return disconnect();
    setChoice((current) => ({ ...current, [area]: level }));
    await action.run(
      async (api) => {
        await api.changeAgentAccess(app.id, { [area]: level });
        await refetch();
      },
      `${accessAreas[area].label} is ${level === "off" ? "off" : `set to ${level}`}`,
      "Saving…",
    );
    setChoice(({ [area]: _, ...rest }) => rest);
  };

  const title = appTitle(shown, accessAreas, access.includes);
  const detail = !app.live
    ? app.lastUsedAt
      ? `Last here ${relativeTime(app.lastUsedAt)}. Your data is fine.`
      : "Your data is fine."
    : isKey
      ? `Private key. ${keyLine(app, now)}.`
      : app.lastUsedAt
        ? `Last used ${relativeTime(app.lastUsedAt)}`
        : "Not used yet";
  const menu: RowAction[] = [
    ...(app.account
      ? [
          {
            id: "rename",
            label: "Rename",
            icon: "edit" as const,
            onPress: () => setRenaming(true),
          },
        ]
      : []),
    {
      id: "disconnect",
      label: isKey ? "End this key" : "Disconnect",
      icon: "disconnected",
      destructive: true,
      menuOnly: true,
      onPress: disconnect,
    },
  ];
  const asks = (area: "mail" | "finances") =>
    policy.data?.reviewBypassEnabled && app.actsAlone.includes(area) ? "Does it alone" : "Asks you";
  const askRows = (
    [
      ["mail", "send", "Sending email"],
      ["finances", "wallet", "Bank connections"],
    ] as const
  ).filter(([area]) => access.full && levelOf(shown, area) === "change");
  const body = (
    <>
      {!app.live && app.agents.length > 0 && (
        <>
          <SectionTitle title="Paused until you reconnect" />
          <RowGroup>
            {app.agents.map((key) => (
              <PageRow
                key={key}
                leading={
                  <RowTile
                    icon={key === "coordinator" ? "memory" : key}
                    color={key === "coordinator" ? rowTone.ink : t[key]}
                  />
                }
                title={agentNames[key]}
                onPress={() => router.push(upkeepPath(key))}
              />
            ))}
          </RowGroup>
          <PageNote text="Sign in again as the same agent and they carry on by themselves." />
        </>
      )}
      {app.live && (
        <RowGroup>
          {offered.map((area) => (
            <AccessRow
              key={area}
              area={area}
              offered={app.allOrNothing ? [] : everyLevel}
              value={levelOf(shown, area)}
              disabled={action.pending}
              onChange={(level) => level !== levelOf(shown, area) && void change(area, level)}
            />
          ))}
        </RowGroup>
      )}
      {app.live && askRows.length > 0 && policy.data && (
        <RowGroup>
          {askRows.map(([area, icon, label]) => (
            <PageRow
              key={area}
              leading={<RowTile icon={icon} color={rowTone.gray} />}
              title={label}
              value={asks(area)}
              action
              onPress={() => router.push("/settings/agents/policy")}
            />
          ))}
        </RowGroup>
      )}
      {app.live && app.agents.length > 0 && (
        <>
          <SectionTitle title="What it runs" />
          <RowGroup>
            {app.agents.map((key) => (
              <PageRow
                key={key}
                leading={
                  <RowTile
                    icon={key === "coordinator" ? "memory" : key}
                    color={key === "coordinator" ? rowTone.ink : t[key]}
                  />
                }
                title={agentNames[key]}
                onPress={() => router.push(upkeepPath(key))}
              />
            ))}
          </RowGroup>
        </>
      )}
      <PageNote
        text={`Connected ${shortDate(app.connectedAt)}${app.returnsTo ? ` from ${placeOf(app.returnsTo)}` : ""}.`}
      />
    </>
  );
  const footer = !app.live && (
    <>
      <PageButton label="Disconnect" onPress={disconnect} />
      <PageButton
        primary
        label="Sign in again"
        onPress={() => router.push(connectPath(reconnectKind(app)))}
      />
    </>
  );
  if (!hasPictures)
    return (
      <PhonePage refreshScope={["settings"]} footer={footer}>
        <PageBar title={app.name} menu={menu} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.lg }}>
          <AppTile app={app} size={56} />
          <View style={{ flex: 1 }}>
            <PageTitle title={title} />
            <Text style={{ color: t.secondary, fontSize: 16, marginTop: 2 }}>{detail}</Text>
          </View>
        </View>
        {body}
      </PhonePage>
    );
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <PageBar title={app.name} menu={menu} />
      <PictureScreen
        tabBar={false}
        refreshScope={["settings"]}
        picture={{
          palette: nightPalette,
          title,
          detail,
          art: areas.length > 0 && (
            <AgentWires
              apps={[shown]}
              areas={areas}
              layout={oneAppWires}
              now={now}
              name={`app-${app.id}`}
            />
          ),
          artHeight: areas.length ? wiresHeight(areas.length, oneAppWires, false) : 40,
          artLabel: wiresLabel([shown], areas),
        }}
      >
        {body}
      </PictureScreen>
      {footer && <PageFooter>{footer}</PageFooter>}
    </View>
  );
}

function Rename({
  name,
  accountId,
  refetch,
  onDone,
}: {
  name: string;
  accountId: string;
  refetch: () => Promise<unknown>;
  onDone: () => void;
}) {
  const action = useSettingsAction();
  const [draft, setDraft] = useState(name);
  const clean = draft.trim();
  useDirtyDismiss(clean !== name, action.pending);
  return (
    <PhonePage
      footer={
        <>
          <PageButton label="Cancel" disabled={action.pending} onPress={onDone} />
          <PageButton
            primary
            label="Save"
            disabled={!clean || clean === name || action.pending}
            onPress={() =>
              void action
                .run(
                  async (api) => {
                    await api.updateAgentAccount(accountId, { displayName: clean });
                    await refetch();
                  },
                  `It is called ${clean} now`,
                  "Saving…",
                )
                .then(({ ok }) => ok && onDone())
            }
          />
        </>
      }
    >
      <PageBar title="Rename" />
      <PageTitle title="What do you call it?" />
      <RowGroup>
        <Field
          label="Name"
          value={draft}
          onChangeText={setDraft}
          maxLength={80}
          autoFocus
          editable={!action.pending}
        />
      </RowGroup>
      <PageNote text="Useful when you have two accounts of one app. It changes nothing else." />
    </PhonePage>
  );
}
