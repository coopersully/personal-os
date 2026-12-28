import type {
  AgentOverview,
  AgentOverviewAgent,
  ConnectedApp,
  CustomAutomation,
  WorkspaceAgentKey,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { type PropsWithChildren, type ReactNode, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import Svg from "react-native-svg";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useWorkspaceHeader } from "../../components/header-page";
import { PictureScreen } from "../../components/picture-screen";
import type { RowAction } from "../../components/row-action-button";
import { Screen } from "../../components/screen";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { awayZone, useRereadInZone } from "../calendar/shown-zone";
import { PageRow, RowButton, RowGroup, SectionTitle } from "../tasks/page-parts";
import {
  agentLine,
  agentNames,
  dayDetail,
  runTime,
  troubleTitle,
  upkeepAgents,
} from "./agent-activity";
import { agentPitch, isHosted, TurnOnChip } from "./agent-turn-on";
import { nightPalette } from "./agents-night";
import {
  AgentWires,
  nodeHeights,
  phoneWires,
  type WireLayout,
  wiredApps,
  wiresHeight,
  wiresLabel,
} from "./agents-wires";
import { AppCard, AppTile, ConnectCard } from "./app-tile";
import {
  automationGlyphs,
  automationLine,
  automationPath,
  useAutomations,
} from "./automation-look";
import {
  appLine,
  appPath,
  appsTitle,
  connectPath,
  isUnused,
  keyLine,
  reconnectKind,
  wiredAreas,
} from "./connected-apps";
import { useAgentOverview, useConnectedApps } from "./overview-data";
import { LoadState } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

export const upkeepPath = (agent: WorkspaceAgentKey) =>
  `/settings/agents/upkeep?agent=${agent}` as Href;
const open = (path: string) => () => router.push(path as Href);

/** Everything both layouts of the page show. Times are read against the moment they were fetched. */
function useAgentsHome() {
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  const overview = useAgentOverview();
  const connected = useConnectedApps();
  const automations = useAutomations(access.full);
  const glance = useQuery({
    queryKey: ["today", state.user?.id, "glance"],
    queryFn: () => session.api().getTodayGlance(awayZone(state.user?.planningTimezone)),
    enabled: access.full,
    staleTime: 60_000,
    meta: { scopedReadFeedback: true },
  });
  useRereadInZone(glance.data?.timeZone, glance.refetch);
  const data = overview.data;
  const now = useMemo(() => new Date(data?.asOf ?? Date.now()), [data?.asOf]);
  const all = connected.data ?? [];
  const apps = all.filter((app) => app.kind === "app");
  const areas = wiredAreas.filter(access.includes);
  const questions = glance.data && (glance.data.decisions ?? glance.data.needsYou).length;
  const ready = !!data && !!connected.data;
  const lost = apps.find((app) => !app.live);
  const failed = [overview, connected].find((query) => query.isError);
  const title = ready
    ? (!lost && all.length && troubleTitle(data, now)) || appsTitle(all, now)
    : failed
      ? "Agents"
      : "Checking on your agents";
  const detail = ready
    ? lost
      ? "Its agents wait until you sign it in again. Your data is fine."
      : all.length
        ? dayDetail(data, questions)
        : "nohmi has no AI of its own. Claude, Codex or ChatGPT can work here for you."
    : failed
      ? "Part of this page didn’t load."
      : undefined;
  return {
    access,
    all,
    apps,
    lost,
    keys: all.filter((app) => app.kind === "key"),
    areas,
    automations: automations.data,
    data,
    detail,
    now,
    ready,
    title,
    retry: {
      isError: !!failed,
      refetch: () => {
        for (const query of [overview, connected]) if (query.isError) void query.refetch();
      },
    },
  };
}
type Home = ReturnType<typeof useAgentsHome>;

const activityAction: RowAction = {
  id: "activity",
  label: "Activity",
  icon: "history",
  onPress: open("/settings/activity"),
};
const connectAction: RowAction = {
  id: "connect",
  label: "Connect an app",
  icon: "add",
  onPress: open("/settings/agents/setup"),
};

/** The person's apps, what they reach, and what every agent did today. */
export function AgentsOverviewScreen() {
  const { state, session } = useAuth();
  return state.user ? (
    <WorkspaceChrome place="agents">
      <PhoneHome key={`${state.user.id}:${session.epoch()}`} />
    </WorkspaceChrome>
  ) : null;
}

function PhoneHome() {
  const home = useAgentsHome();
  const { all, areas, data, now, ready } = home;
  useWorkspaceHeader({ menu: [...(home.access.full ? [activityAction] : []), connectAction] });
  const drawn = !!data && ready && all.length > 0 && areas.length > 0;
  return (
    <PictureScreen
      tabBar={false}
      refreshScope={["settings", "today"]}
      picture={{
        palette: nightPalette,
        title: home.title,
        detail: home.detail,
        art: drawn && data && (
          <AgentWires apps={all} areas={areas} layout={phoneWires} overview={data} now={now} />
        ),
        artHeight: drawn ? wiresHeight(areas.length, phoneWires, true) : 40,
        artLabel: drawn ? wiresLabel(all, areas, data) : undefined,
        ...(drawn && {
          spots: () => {
            const shown = wiredApps(all);
            const heights = nodeHeights(shown.length, areas.length, phoneWires);
            const size = 48;
            return shown.map((app, index) => ({
              id: app.id,
              label: app.name,
              x: phoneWires.node.x - size / 2,
              y: (heights[index] ?? 0) - size / 2,
              width: size,
              height: size,
              onPress: () => router.push(appPath(app.id)),
            }));
          },
        }),
      }}
    >
      {ready ? (
        <>
          <Upkeep home={home} />
          <Yours home={home} />
          <Apps home={home} />
          <More home={home} />
        </>
      ) : (
        <LoadState query={home.retry} label="Loading agents" />
      )}
    </PictureScreen>
  );
}

/** The same page beside the sidebar: the day across the whole window, then three columns. */
export function AgentsDeskScreen() {
  const { state, session } = useAuth();
  return state.user ? <Desk key={`${state.user.id}:${session.epoch()}`} /> : null;
}

const deskSide = 28;
/** The drawing in a window `width` wide. It keeps its sizes and gives the day the extra room. */
export const deskWires = (width: number): WireLayout =>
  width < 640
    ? { ...phoneWires, lines: { left: 112, right: width - 18 } }
    : {
        node: { x: 58, r: 25 },
        lines: { left: Math.min(420, Math.round(width * 0.34)), right: width - 6 },
        top: 32,
        gap: 56,
        fontSize: 15,
      };

function Desk() {
  const t = useTheme();
  const home = useAgentsHome();
  const [width, setWidth] = useState(0);
  const { access, all, areas, data, now, ready } = home;
  const wide = width >= 1040;
  const middle = width >= 700;
  const columns = [
    <Upkeep key="upkeep" home={home} />,
    <View key="yours" style={{ gap: 16 }}>
      <Yours home={home} />
      {!wide && <Apps home={home} />}
      {!wide && <More home={home} />}
    </View>,
    ...(wide
      ? [
          <View key="apps" style={{ gap: 16 }}>
            <Apps home={home} />
            <More home={home} />
          </View>,
        ]
      : []),
  ];
  return (
    <Screen edgeToEdge refreshScope={["settings", "today"]}>
      <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        <View
          style={{
            paddingTop: 26,
            paddingBottom: 40,
            paddingHorizontal: deskSide,
            backgroundColor: nightPalette.top,
            experimental_backgroundImage: `linear-gradient(${nightPalette.top}, ${nightPalette.bottom})`,
          }}
        >
          <View
            style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 12 }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 300 }}>
              <Text
                accessibilityRole="header"
                style={{
                  color: nightPalette.ink,
                  fontSize: middle ? 40 : 33,
                  lineHeight: middle ? 44 : 36,
                  fontWeight: "700",
                  letterSpacing: -1,
                }}
              >
                {home.title}
              </Text>
              {home.detail && (
                <Text
                  style={{ color: nightPalette.ink, fontSize: 17, lineHeight: 24, marginTop: 6 }}
                >
                  {home.detail}
                </Text>
              )}
            </View>
            {ready && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                {access.full && <SkyButton label="Activity" onPress={activityAction.onPress} />}
                {home.lost ? (
                  <SkyButton
                    solid
                    label="Sign in again"
                    onPress={open(connectPath(reconnectKind(home.lost)) as string)}
                  />
                ) : (
                  <SkyButton solid label={connectAction.label} onPress={connectAction.onPress} />
                )}
              </View>
            )}
          </View>
          {data && ready && all.length > 0 && areas.length > 0 && width > 0 && (
            <DeskDay
              apps={all}
              areas={areas}
              overview={data}
              now={now}
              width={width - deskSide * 2}
            />
          )}
        </View>
        <View
          style={{
            marginTop: -26,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            backgroundColor: t.canvas,
            paddingHorizontal: middle ? deskSide : 18,
            paddingVertical: 20,
            gap: 28,
            flexDirection: middle ? "row" : "column",
          }}
        >
          {ready ? (
            columns.map((column) => (
              <View key={column.key} style={middle ? { flex: 1, minWidth: 0 } : undefined}>
                {column}
              </View>
            ))
          ) : (
            <View style={{ flex: 1 }}>
              <LoadState query={home.retry} label="Loading agents" />
            </View>
          )}
        </View>
      </View>
    </Screen>
  );
}

/** The drawing at its real size. Pointing at an app dims the lines of the others. */
function DeskDay({
  apps,
  areas,
  overview,
  now,
  width,
}: {
  apps: readonly ConnectedApp[];
  areas: Home["areas"];
  overview: AgentOverview;
  now: Date;
  width: number;
}) {
  const [lit, setLit] = useState<string | null>(null);
  const layout = deskWires(width);
  const height = wiresHeight(areas.length, layout, true) - 14;
  const shown = wiredApps(apps);
  const heights = nodeHeights(shown.length, areas.length, layout);
  const size = layout.node.r * 2 + 6;
  return (
    <View style={{ marginTop: 14 }}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={wiresLabel(apps, areas, overview)}
      >
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <AgentWires
            apps={apps}
            areas={areas}
            layout={layout}
            overview={overview}
            now={now}
            lit={lit}
          />
        </Svg>
      </View>
      {shown.map((app, index) => (
        <Pressable
          key={app.id}
          accessibilityRole="button"
          accessibilityLabel={app.name}
          onPress={() => router.push(appPath(app.id))}
          onHoverIn={() => setLit(app.id)}
          onHoverOut={() => setLit(null)}
          onFocus={() => setLit(app.id)}
          onBlur={() => setLit(null)}
          style={{
            position: "absolute",
            left: layout.node.x - size / 2,
            top: (heights[index] ?? 0) - size / 2,
            width: size,
            height: size,
            borderRadius: size / 2,
          }}
        />
      ))}
    </View>
  );
}

export function SkyButton({
  label,
  solid = false,
  onPress,
}: {
  label: string;
  solid?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        borderRadius: 22,
        paddingHorizontal: 20,
        justifyContent: "center",
        backgroundColor: solid ? "#ffffff" : "rgba(255,255,255,0.17)",
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text
        style={{ color: solid ? nightPalette.top : "#ffffff", fontSize: 16, fontWeight: "600" }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function Heading({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <SectionTitle title={title} />
      {children as ReactNode}
    </View>
  );
}

/** nohmi's own agents, the coordinator first. */
function Upkeep({ home: { access, data, now, apps } }: { home: Home }) {
  const t = useTheme();
  if (!data) return null;
  const byKey = new Map(data.agents.map((agent) => [agent.agent, agent]));
  const agents = (["coordinator", ...upkeepAgents] as const).flatMap((key) => {
    const agent = byKey.get(key);
    return agent && (key === "coordinator" ? access.full : access.includes(key)) ? [agent] : [];
  });
  if (!agents.length) return null;
  // Finances turns on from its own page, where its rules about money are set too.
  const offHosted = agents.flatMap(({ agent, state, pending }) =>
    state === "off" && !pending && isHosted(agent) ? [agent] : [],
  );
  const row = (agent: AgentOverviewAgent) => {
    const { agent: key, state: status, lastRunAt } = agent;
    const hosted = isHosted(key) ? key : null;
    const offered = status === "off" && !agent.pending;
    return (
      <PageRow
        key={key}
        leading={
          <RowTile
            icon={key === "coordinator" ? "memory" : key}
            color={key === "coordinator" ? rowTone.ink : t[key]}
          />
        }
        title={agentNames[key]}
        detail={
          offered
            ? hosted
              ? agentPitch[hosted]
              : "Sorts charges, watches the budget"
            : agentLine(data, agent, now)
        }
        {...(offered && hosted
          ? { trailing: <TurnOnChip agent={hosted} /> }
          : {
              value: offered ? "Turn on" : lastRunAt ? runTime(lastRunAt, now) : undefined,
              action: true,
            })}
        onPress={() => router.push(upkeepPath(key))}
      />
    );
  };
  return (
    <View style={{ gap: 12 }}>
      <Heading title="Upkeep">
        {offHosted.length > 1 && apps.length > 0 && (
          <RowButton
            label="Turn on all"
            accessibilityLabel={`Turn on all ${offHosted.length}`}
            onPress={() => router.push(turnOnPath(offHosted))}
          />
        )}
      </Heading>
      <RowGroup>{agents.map(row)}</RowGroup>
    </View>
  );
}

/** The automations the person made, or the way to make a first one. */
function Yours({ home: { automations: loaded, access } }: { home: Home }) {
  if (!access.full || !loaded) return null;
  const now = new Date(loaded.asOf);
  const add = open("/settings/agents/automation-new");
  if (!loaded.automations.length)
    return (
      <RowGroup>
        <PageRow
          leading={<RowTile icon="add" color={rowTone.orange} />}
          title="Make your own"
          detail="Say what to do and when, and Claude or Codex does it"
          onPress={add}
        />
      </RowGroup>
    );
  return (
    <View style={{ gap: 12 }}>
      <Heading title="Yours">
        <RowButton label="New" accessibilityLabel="New automation" onPress={add} />
      </Heading>
      <RowGroup>
        {loaded.automations.map((automation: CustomAutomation) => (
          <PageRow
            key={automation.id}
            leading={<RowTile icon={automationGlyphs[automation.icon]} color={rowTone.orange} />}
            title={automation.name}
            detail={automationLine(automation, now)}
            value={automation.lastRun ? runTime(automation.lastRun.startedAt, now) : undefined}
            action
            onPress={() => router.push(automationPath(automation.id))}
          />
        ))}
      </RowGroup>
    </View>
  );
}

/** Every connected app as a card, two to a row. */
function Apps({ home: { apps, areas, now } }: { home: Home }) {
  const connect = open("/settings/agents/setup");
  // An odd last card would stretch, so the way to add one takes the empty place.
  return (
    <View style={{ gap: 12 }}>
      <SectionTitle title="Connected" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {apps.map((app) => (
          <AppCard
            key={app.id}
            app={app}
            line={appLine(app)}
            areas={areas}
            now={now}
            onPress={() => router.push(appPath(app.id))}
          />
        ))}
        <ConnectCard
          title={apps.length ? "Connect another" : "Connect an app"}
          detail="Any app that speaks MCP"
          onPress={connect}
        />
        {apps.length % 2 === 0 && <View style={{ flexGrow: 1, flexBasis: "46%" }} />}
      </View>
    </View>
  );
}

/** Keys, and the pages about every app at once. */
function More({ home: { all, keys, now, access } }: { home: Home }) {
  const idle = all.filter((app) => app.live && isUnused(app, now)).length;
  return (
    <RowGroup>
      {keys.map((key) => (
        <PageRow
          key={key.id}
          leading={<AppTile app={key} size={36} />}
          title={key.name}
          detail={`Private key. ${keyLine(key, now)}.`}
          onPress={() => router.push(appPath(key.id))}
        />
      ))}
      {all.length > 0 && (
        <PageRow
          leading={<RowTile icon="showPassword" color={rowTone.gray} />}
          title="Who can see what"
          value={idle ? `${idle} to check` : undefined}
          action
          onPress={open("/settings/agents/access")}
        />
      )}
      {access.full && (
        <PageRow
          leading={<RowTile icon="hand" color={rowTone.gray} />}
          title="When they ask you"
          onPress={open("/settings/agents/policy")}
        />
      )}
      <PageRow
        leading={<RowTile icon="check" color={rowTone.gray} />}
        title="Waiting for your yes"
        onPress={open("/settings/agents/reviews")}
      />
    </RowGroup>
  );
}
