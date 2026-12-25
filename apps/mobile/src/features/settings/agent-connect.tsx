import { type ConnectedApp, hostedAgentKeys } from "@personal-os/domain";
import { type Href, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { type ReactNode, useCallback, useState } from "react";
import { Linking, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useWorkspaceAccess } from "../../navigation/access";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { MarkTile } from "./app-tile";
import {
  type AppBrand,
  appPath,
  type ConnectKind,
  connectKinds,
  connectPath,
} from "./connected-apps";
import { CopyLine } from "./copy-line";
import { useSettingsResource } from "./data";
import { useAgentOverview } from "./overview-data";
import { LoadState, PageBar, PageButton, PageNote, PhonePage } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

type Step = { text: string; copy?: { label: string; text: string } };
type Way = {
  name: string;
  where: string;
  brand?: AppBrand;
  /** Where the first step happens, when it has an address. */
  opens?: { label: string; url: string };
  steps: (address: string) => readonly Step[];
};

/** Each app's own way in, as its maker documents it (checked December 2026). */
export const connectWays: Record<ConnectKind, Way> = {
  claude: {
    name: "Claude",
    where: "The app on your phone, computer or the web",
    brand: "claude",
    opens: { label: "Open Claude", url: "https://claude.ai/customize/connectors" },
    steps: (address) => [
      { text: "Copy nohmi’s address", copy: { label: "address", text: address } },
      { text: "In Claude, choose Add custom connector, paste it and choose Add" },
      { text: "Choose Connect, then pick what it can see" },
    ],
  },
  chatgpt: {
    name: "ChatGPT",
    where: "Set it up on the web, then use it anywhere",
    brand: "chatgpt",
    opens: { label: "Open ChatGPT", url: "https://chatgpt.com/plugins" },
    steps: (address) => [
      { text: "Copy nohmi’s address", copy: { label: "address", text: address } },
      { text: "In ChatGPT, choose +, then Add custom MCP server" },
      { text: "Paste it as the server URL, keep OAuth, and create it" },
      { text: "Sign in, then pick what it can see" },
    ],
  },
  codex: {
    name: "Codex",
    where: "The app or the terminal on your computer",
    brand: "codex",
    steps: (address) => [
      {
        text: "Run this in a terminal",
        copy: { label: "first command", text: `codex mcp add nohmi --url ${address}` },
      },
      {
        text: "Then sign in with this",
        copy: { label: "sign-in command", text: "codex mcp login nohmi" },
      },
      { text: "Pick what it can see. The Codex app has it too." },
    ],
  },
  "claude-code": {
    name: "Claude Code",
    where: "In the terminal on your computer",
    brand: "claude",
    steps: (address) => [
      {
        text: "Run this in a terminal",
        copy: {
          label: "first command",
          text: `claude mcp add --transport http --scope user nohmi ${address}`,
        },
      },
      {
        text: "Then sign in with this",
        copy: { label: "sign-in command", text: "claude mcp login nohmi" },
      },
      { text: "Pick what it can see" },
    ],
  },
  other: {
    name: "another app",
    where: "Any app that speaks MCP",
    steps: (address) => [
      { text: "Copy nohmi’s address", copy: { label: "address", text: address } },
      { text: "Add it where the app keeps its MCP servers or connectors" },
      { text: "Sign in when it asks, then pick what it can see" },
    ],
  },
};

export function ConnectAgentScreen() {
  const { app } = useLocalSearchParams<{ app?: string }>();
  const { state, session } = useAuth();
  const kind = connectKinds.find((value) => value === app);
  if (!state.user) return null;
  return kind ? (
    <ConnectOne key={`${state.user.id}:${session.epoch()}:${kind}`} kind={kind} />
  ) : (
    <Choose />
  );
}

function Choose() {
  return (
    <PhonePage>
      <PageBar title="Connect an app" />
      <PageTitle title="Which app do you use?" />
      <RowGroup>
        {connectKinds.map((kind) => {
          const { name, where, brand } = connectWays[kind];
          return (
            <PageRow
              key={kind}
              leading={<MarkTile brand={brand} name={kind === "other" ? "…" : name} size={36} />}
              title={kind === "other" ? "Another app" : name}
              detail={where}
              onPress={() => router.push(connectPath(kind))}
            />
          );
        })}
      </RowGroup>
      <SectionTitle title="For something you wrote" />
      <RowGroup>
        <PageRow
          leading={<MarkTile size={36} />}
          title="Make a private key"
          detail="For a script or a program that can’t sign in"
          onPress={() => router.push("/settings/agents/key" as Href)}
        />
      </RowGroup>
    </PhonePage>
  );
}

const pollMs = 4_000;
const signature = (app: ConnectedApp) => `${app.id}:${app.connectedAt}:${app.live}`;

/** One app's steps. It watches for the app to arrive and then says so by itself. */
function ConnectOne({ kind }: { kind: ConnectKind }) {
  const access = useWorkspaceAccess();
  const way = connectWays[kind];
  const guide = useSettingsResource("agent-guide", (api) => api.getAgentConnectionGuide());
  // A missed check is made again in seconds, so it has nothing to report.
  const list = useSettingsResource("connected-apps", (api) => api.listConnectedApps(), true, true);
  const { refetch } = list;
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  // Only a list read since this page opened counts; an older copy could miss an app.
  const [opened] = useState(() => Date.now());
  if (!before && list.data && list.dataUpdatedAt >= opened)
    setBefore(new Set(list.data.map(signature)));
  const arrived =
    before &&
    list.data?.find((app) => app.kind === "app" && app.live && !before.has(signature(app)));
  useFocusEffect(
    useCallback(() => {
      if (arrived) return;
      void refetch();
      const timer = setInterval(() => void refetch(), pollMs);
      return () => clearInterval(timer);
    }, [refetch, arrived]),
  );
  if (arrived) return <Arrived app={arrived} full={access.full} />;
  const address = guide.data?.mcpUrl;
  const { opens } = way;
  return (
    <PhonePage
      footer={
        address && (
          <>
            <PageButton
              label="Another app"
              onPress={() => router.replace("/settings/agents/setup" as Href)}
            />
            {opens && (
              <PageButton
                primary
                label={opens.label}
                onPress={() =>
                  void Linking.openURL(opens.url).catch(() =>
                    actionToast(`Couldn’t open ${way.name}`).error(`Go to ${opens.url} yourself.`),
                  )
                }
              />
            )}
          </>
        )
      }
    >
      <PageBar title={`Connect ${way.name}`} />
      <PageTitle title={`Add nohmi to ${way.name}`} />
      {!address ? (
        <LoadState query={guide} label="Loading steps" />
      ) : (
        <>
          <RowGroup>
            {way.steps(address).map((step, index) => (
              <StepRow key={step.text} number={index + 1} text={step.text}>
                {step.copy && <CopyLine {...step.copy} />}
              </StepRow>
            ))}
          </RowGroup>
          <PageNote text="Keep this page open. It moves on by itself once the app is in." />
          {kind === "claude" && guide.data?.textingMcpUrl && (
            <>
              <SectionTitle title="To answer your texts" />
              <RowGroup>
                <StepRow
                  number={1}
                  text="Add a second connector called nohmi Texting, and pick it in the routine that replies"
                >
                  <CopyLine label="texting address" text={guide.data.textingMcpUrl} />
                </StepRow>
              </RowGroup>
            </>
          )}
        </>
      )}
    </PhonePage>
  );
}

export function StepRow({
  number,
  text,
  children,
}: {
  number: number;
  text: string;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 12, padding: 14 }}>
      <View
        accessible={false}
        aria-hidden
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: t.canvas,
        }}
      >
        <Text allowFontScaling={false} style={{ color: t.ink, fontSize: 14, fontWeight: "600" }}>
          {number}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 10, paddingTop: 2 }}>
        <Text style={{ color: t.ink, fontSize: 16, lineHeight: 22 }}>{text}</Text>
        {children}
      </View>
    </View>
  );
}

/** The app is in: what it got, and the one thing left that makes it useful. */
function Arrived({ app, full }: { app: ConnectedApp; full: boolean }) {
  const overview = useAgentOverview();
  const off = hostedAgentKeys.filter((key) =>
    overview.data?.agents.some((agent) => agent.agent === key && agent.state === "off"),
  );
  const upkeep = full && off.length > 0;
  return (
    <PhonePage
      footer={
        <>
          <PageButton primary={!upkeep} label="Done" onPress={() => leaveTo("/settings/agents")} />
          {upkeep && (
            <PageButton
              primary
              label="Turn on upkeep"
              onPress={() => router.replace(turnOnPath(off))}
            />
          )}
        </>
      }
    >
      <PageBar title="Connected" />
      <PageTitle title={`${app.name} is in`} />
      <RowGroup>
        <PageRow
          title="See what it can do"
          detail="Change it any time"
          onPress={() => router.push(appPath(app.id))}
        />
      </RowGroup>
      {upkeep && (
        <PageNote text="Upkeep is when it tidies your workspaces on a schedule and asks you what it can’t decide." />
      )}
    </PhonePage>
  );
}
