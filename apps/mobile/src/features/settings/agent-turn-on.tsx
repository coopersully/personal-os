import {
  type AgentAccountDirectory,
  type AgentCadence,
  type AgentOverview,
  type AgentOverviewAgent,
  type AutomationHostSurface,
  agentCadenceSchema,
  agentCadenceTrigger,
  agentSetupRequest,
  type HostedAgentKey,
  hostedAgentKeys,
  wordList,
} from "@personal-os/domain";
import { type Href, Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { type PropsWithChildren, type ReactNode, useCallback, useState } from "react";
import { Linking, Platform, Share, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { hasPictures, PictureScreen } from "../../components/picture-screen";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import {
  CheckCircle,
  PageChip,
  PageRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from "../tasks/page-parts";
import { Choice } from "../tasks/ui";
import { agentNames, clockTime, runBroke, runEnded, surfaceNames } from "./agent-activity";
import { cadenceLine, cadenceNames, cadenceOf } from "./agent-cadence";
import { agentColor, agentIcon, opensAgent } from "./agent-look";
import { nightPalette, RunDay } from "./agents-night";
import { useSettingsAction, useSettingsResource } from "./data";
import { useAgentOverview } from "./overview-data";
import { LoadState, PageBar, PageButton, PageFooter, PageNote, PhonePage } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

export const isHosted = (key: string): key is HostedAgentKey =>
  (hostedAgentKeys as readonly string[]).includes(key);

/** What each agent does, in the words shown before it is on. */
export const agentPitch: Record<HostedAgentKey, string> = {
  coordinator: "Puts Today in order",
  notes: "Names and links pages at night",
  mail: "Sorts, sums up, drafts replies",
  tasks: "Finds to-dos, closes what’s done",
  calendar: "Adds events, finds clashes",
};
const promises: Record<HostedAgentKey, readonly [IconName, string, string][]> = {
  mail: [
    ["mail", "Files and sorts new mail", "Into the lists it manages. Yours stay as they are."],
    ["note", "Sums up each conversation", "In a sentence or two"],
    ["edit", "Drafts replies in your voice", "It never sends one"],
  ],
  tasks: [
    ["mail", "Finds to-dos in your mail", "You say yes or no to each one"],
    ["tasks", "Closes what’s clearly done", "Each one has Undo"],
    ["history", "Asks about old tasks", "It never deletes one"],
  ],
  calendar: [
    ["calendar", "Adds times agreed in your mail", "Each one has Undo"],
    ["attention", "Finds clashes", "You choose what gives"],
    ["people", "Asks before others hear of it", "It never invites or replies to anyone"],
  ],
  notes: [
    ["edit", "Names pages without a title", "Each one has Undo"],
    ["link", "Links pages and fills in fields", "It never changes what you wrote"],
    ["comment", "Asks before pages move or combine", "Three questions a day at most"],
  ],
  coordinator: [
    ["today", "Puts Today in order", "What needs you most comes first"],
    ["check", "Keeps your questions together", "One stack, most urgent on top"],
    ["hand", "Leaves the work to the others", "It never changes mail, tasks, events or money"],
  ],
};

/** The apps with a live connection to nohmi. */
export function connectedSurfaces(directory: AgentAccountDirectory) {
  const found = new Set<AutomationHostSurface>();
  for (const connection of directory.connections) {
    if (!connection.active) continue;
    const platform = directory.accounts.find(
      ({ id }) => id === connection.agentAccountId,
    )?.platform;
    if (platform === "claude" || /claude/i.test(connection.label)) found.add("claude_code_routine");
    if (platform === "codex" || /codex/i.test(connection.label)) found.add("codex_desktop");
  }
  return found;
}

/** Claude opens with the request typed in. Codex has no such link, so its request is shared. */
export function sendRequest(surface: AutomationHostSurface, request: string) {
  return surface === "codex_desktop"
    ? Share.share({ message: request }).catch(() =>
        actionToast("Couldn’t share the request").error("Try again in a moment."),
      )
    : Linking.openURL(`https://claude.ai/new?q=${encodeURIComponent(request)}`).catch(() =>
        actionToast("Couldn’t open Claude").error("Try again in a moment."),
      );
}

export function AgentTurnOnScreen() {
  const { agents = "" } = useLocalSearchParams<{ agents?: string }>();
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  // An account only turns on the agents of its own workspaces.
  const named = agents.split(",");
  const keys = hostedAgentKeys.filter((key) => named.includes(key) && opensAgent(key, access));
  if (!keys.length) return <Redirect href="/settings/agents" />;
  return state.user ? (
    <TurnOn key={`${state.user.id}:${session.epoch()}:${keys}`} agents={keys} />
  ) : null;
}

const close = () => (router.canGoBack() ? router.back() : router.replace("/settings/agents"));
const together = (keys: readonly HostedAgentKey[]) => wordList(keys.map((key) => agentNames[key]));

function TurnOn({ agents }: { agents: HostedAgentKey[] }) {
  const overview = useAgentOverview();
  const [asked, setAsked] = useState<HostedAgentKey[] | null>(null);
  if (!overview.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        <PageBar title="Turn on" />
        <LoadState query={overview} label="Loading agents" />
      </PhonePage>
    );
  return asked ? (
    <AgentsWaiting agents={asked} overview={overview.data} refetch={overview.refetch} />
  ) : (
    <Choose
      agents={agents}
      overview={overview.data}
      onAsked={async (keys) => {
        await overview.refetch();
        setAsked(keys);
      }}
    />
  );
}

/** A drawing over a page of rows, with the page's buttons under it. */
function TurnOnPage({
  title,
  detail,
  art,
  header,
  footer,
  children,
}: PropsWithChildren<{
  title: string;
  detail?: string | undefined;
  art: ReactNode;
  header: string;
  footer: ReactNode;
}>) {
  const t = useTheme();
  // Large drawings are the phone's (docs/design/pictures.md); the browser says the same in words.
  if (!hasPictures)
    return (
      <PhonePage refreshScope={["settings"]} footer={footer}>
        <PageBar title={header} />
        <PageTitle title={title} />
        {detail && <PageNote text={detail} />}
        {children}
      </PhonePage>
    );
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      <PageBar title={header} />
      <PictureScreen
        tabBar={false}
        refreshScope={["settings"]}
        picture={{ palette: nightPalette, title, detail, art, artHeight: 92 }}
      >
        {children}
      </PictureScreen>
      <PageFooter>{footer}</PageFooter>
    </View>
  );
}

export const surfaces = ["claude_code_routine", "codex_desktop"] as const;

function Choose({
  agents,
  overview,
  onAsked,
}: {
  agents: readonly HostedAgentKey[];
  overview: AgentOverview;
  onAsked: (agents: HostedAgentKey[]) => Promise<void>;
}) {
  const { state } = useAuth();
  const action = useSettingsAction();
  const directory = useSettingsResource("agent-directory", (api) => api.listAgentAccounts());
  const { refetch } = directory;
  // Connecting happens on another page, so coming back reads whether it worked.
  useFocusEffect(useCallback(() => void refetch(), [refetch]));
  const byKey = new Map(overview.agents.map((agent) => [agent.agent, agent]));
  const only = agents.length === 1 ? agents[0] : undefined;
  const current = only && byKey.get(only);
  const changing = !!current && current.state !== "off";
  const others = overview.agents.find(({ surface }) => surface);
  const connected = directory.data && connectedSurfaces(directory.data);
  const [picked, setPicked] = useState<AutomationHostSurface>();
  const [cadence, setCadence] = useState<AgentCadence>(
    // Notes is tidied once, while the person sleeps.
    only === "notes" ? "daily" : cadenceOf(current?.trigger ?? null),
  );
  const [left, setLeft] = useState<ReadonlySet<HostedAgentKey>>(new Set());
  const surface =
    picked ??
    current?.surface ??
    others?.surface ??
    (connected?.has("codex_desktop") && !connected.has("claude_code_routine")
      ? "codex_desktop"
      : "claude_code_routine");
  const app = surfaceNames[surface];
  const ready = !connected || connected.has(surface);
  const chosen = agents.filter((key) => !left.has(key));
  const timeZone = state.user?.planningTimezone ?? "UTC";
  const trigger = agentCadenceTrigger(only ?? "mail", cadence, surface, timeZone);
  const every = only === "notes" ? "every night" : cadenceNames[cadence].toLowerCase();
  const submit = async () => {
    const asked = await action.run((api) =>
      api.requestAgentSetup({ agents: chosen, hostSurface: surface, cadence }),
    );
    if (!asked.ok) return;
    await onAsked(chosen);
    if (surface === "claude_code_routine") await sendRequest(surface, asked.value.request);
  };
  const title = changing
    ? `Change how often ${agentNames[only as HostedAgentKey]} runs`
    : only === "coordinator"
      ? `Today, put in order ${every}`
      : only
        ? `${agentNames[only]}, looked after ${every}`
        : `Turn on ${agents.length} at once`;
  return (
    <TurnOnPage
      header={only ? agentNames[only] : "Turn on agents"}
      title={title}
      detail={changing ? `Now ${cadenceLine(current.trigger).toLowerCase()}` : undefined}
      art={<RunDay agents={agents} trigger={trigger} waiting />}
      footer={
        <>
          <PageButton label="Not now" onPress={close} />
          {ready ? (
            <PageButton
              primary
              label={`${changing ? "Change" : "Set up"} in ${app}`}
              disabled={!chosen.length || action.pending || !directory.isFetched}
              onPress={() => void submit()}
            />
          ) : (
            <PageButton
              primary
              label={`Connect ${app}`}
              onPress={() => router.push("/settings/agents/setup")}
            />
          )}
        </>
      }
    >
      {!changing && (
        <RowGroup>
          {only
            ? promises[only].map(([icon, line, detail]) => (
                <PageRow
                  key={line}
                  leading={<AgentTile agent={only} icon={icon} />}
                  title={line}
                  detail={detail}
                />
              ))
            : agents.map((key) => (
                <PageRow
                  key={key}
                  check={
                    <CheckCircle
                      label={`Turn on ${agentNames[key]}`}
                      checked={!left.has(key)}
                      onPress={() =>
                        setLeft((keys) => {
                          const next = new Set(keys);
                          if (!next.delete(key)) next.add(key);
                          return next;
                        })
                      }
                    />
                  }
                  leading={<AgentTile agent={key} />}
                  title={agentNames[key]}
                  detail={agentPitch[key]}
                />
              ))}
        </RowGroup>
      )}
      <RowGroup>
        <Choice
          label="Runs in"
          icon="agent"
          value={surface}
          disabled={action.pending}
          options={surfaces.map((value) => ({ value, label: surfaceNames[value] }))}
          onChange={(value) => setPicked(value as AutomationHostSurface)}
        />
        {only !== "notes" && (
          <Choice
            label="How often"
            icon="clock"
            value={cadence}
            disabled={action.pending}
            options={agentCadenceSchema.options.map((value) => ({
              value,
              label: cadenceNames[value],
            }))}
            onChange={(value) => setCadence(value as AgentCadence)}
          />
        )}
        {/* The browser has no page for one agent’s steps. */}
        {only && Platform.OS !== "web" && (
          <PageRow
            leading={<RowTile icon="note" color={rowTone.gray} />}
            title="Every step it follows"
            onPress={() => router.push(`/settings/agents/upkeep?agent=${only}&from=setup` as Href)}
          />
        )}
      </RowGroup>
      {ready && chosen.includes("coordinator") && !(only && changing) && (
        <PageNote
          text={`Turning on the coordinator lets ${app} read and reorder Today, and see what your other agents are doing.`}
        />
      )}
      {ready && chosen.includes("notes") && !(only && changing) && (
        <PageNote
          text={`Turning on Notes lets ${app} read and tidy your pages, except the private ones.`}
        />
      )}
      <PageNote
        text={
          !ready
            ? `${app} isn’t connected to nohmi yet. You do that once, and every agent uses it.`
            : surface === "codex_desktop"
              ? "Codex runs only while your computer and the Codex app are on."
              : `${only ? "This is" : "Each one is"} a scheduled task in your own Claude and uses some of your plan. Run ${only ? "it" : "them"} less often if you reach your limit.`
        }
      />
    </TurnOnPage>
  );
}

export function AgentTile({ agent, icon }: { agent: HostedAgentKey; icon?: IconName }) {
  const t = useTheme();
  return <RowTile icon={icon ?? agentIcon(agent)} color={agentColor(agent, t)} />;
}

type HostedAgent = AgentOverviewAgent & { agent: HostedAgentKey };
const hosted = (overview: AgentOverview) =>
  hostedAgentKeys.flatMap((key) =>
    overview.agents.filter((agent): agent is HostedAgent => agent.agent === key),
  );
/** After this long without an answer the page says what to look at instead. */
export const stuckMs = 10 * 60_000;

/** From the tap until the first run has reported. It only says on once the app has set it up. */
export function AgentsWaiting({
  agents,
  overview,
  refetch,
}: {
  agents: readonly HostedAgentKey[];
  overview: AgentOverview;
  refetch: () => Promise<unknown>;
}) {
  const action = useSettingsAction();
  const mine = hosted(overview).filter(({ agent }) => agents.includes(agent));
  // Once an agent is set up its request is gone, so when it was asked is kept.
  const [asked, setAsked] = useState<ReadonlyMap<HostedAgentKey, string>>(new Map());
  const fresh = mine.filter(
    ({ agent, pending }) => pending && asked.get(agent) !== pending.requestedAt,
  );
  if (fresh.length)
    setAsked(
      new Map([...asked, ...fresh.map((a) => [a.agent, a.pending?.requestedAt ?? ""] as const)]),
    );
  const [before] = useState(() => new Set(mine.flatMap((a) => (a.state === "off" ? [] : a.agent))));
  const waiting = mine.filter(({ pending }) => pending);
  const now = new Date(overview.asOf);
  const firstRun = (agent: HostedAgent) => {
    const since = asked.get(agent.agent);
    return agent.lastRun && since && agent.lastRun.startedAt >= since ? agent.lastRun : null;
  };
  // Its request ended without it being set up: canceled somewhere else, or a week went by.
  const dropped = mine.filter((agent) => !agent.pending && agent.state === "off");
  const running = mine.filter((agent) => {
    const run = firstRun(agent);
    return !agent.pending && agent.state !== "off" && !(run && runEnded(run, now));
  });
  const request = waiting[0]?.pending;
  const long = (since: string | undefined) =>
    !!since && now.getTime() - new Date(since).getTime() > stuckMs;
  const stuck = long(request?.requestedAt);
  const unstarted = running.filter((agent) => !firstRun(agent) && long(asked.get(agent.agent)));
  const slow = waiting.length
    ? stuck
    : dropped.every(({ agent }) => asked.has(agent)) && unstarted.length === running.length;
  const live = waiting.length > 0 || running.length > 0 || dropped.length > 0;
  useFocusEffect(
    useCallback(() => {
      if (!live) return;
      const timer = setInterval(() => void refetch(), slow ? 30_000 : 5_000);
      return () => clearInterval(timer);
    }, [live, slow, refetch]),
  );
  const only = mine.length === 1 ? mine[0] : undefined;
  const names = together(mine.map(({ agent }) => agent));
  const surface =
    request?.surface ?? mine.find((agent) => agent.surface)?.surface ?? "claude_code_routine";
  const app = surfaceNames[surface];
  const header = only ? agentNames[only.agent] : "Turn on agents";
  const trigger = request?.trigger ?? mine[0]?.trigger ?? null;

  if (waiting.length) {
    const text = agentSetupRequest(waiting.map(({ agent }) => agent));
    const cancel = async () => {
      const result = await action.run(async (api) => {
        for (const { agent } of waiting) await api.cancelAgentSetup(agent);
      }, "Setup canceled");
      if (result.ok) close();
      await refetch();
    };
    const kept = waiting.filter(({ agent }) => before.has(agent));
    const names = together(waiting.map(({ agent }) => agent));
    return (
      <TurnOnPage
        header={header}
        title={
          stuck
            ? `${app} hasn’t set up ${names} yet`
            : surface === "codex_desktop"
              ? "Paste this into Codex"
              : `Waiting for ${app}`
        }
        detail={
          kept.length
            ? `${together(kept.map(({ agent }) => agent))} ${kept.length === 1 ? "keeps" : "keep"} the old schedule until then`
            : stuck
              ? "Nothing is running, and nothing changed"
              : "Come back any time. This page updates by itself."
        }
        art={<RunDay agents={waiting.map(({ agent }) => agent)} trigger={trigger} waiting />}
        footer={
          <>
            <PageButton label="Cancel" disabled={action.pending} onPress={() => void cancel()} />
            <PageButton
              primary
              label={
                surface === "codex_desktop" ? "Share request" : stuck ? "Try again" : "Open Claude"
              }
              onPress={() => void sendRequest(surface, text)}
            />
          </>
        }
      >
        {surface === "codex_desktop" && <RequestText text={text} />}
        <InApp surface={surface} stuck={stuck} trigger={trigger} count={waiting.length} />
        {mine.length > waiting.length && <Results agents={mine} firstRun={firstRun} now={now} />}
      </TurnOnPage>
    );
  }

  if (dropped.length) {
    const keys = dropped.map(({ agent }) => agent);
    const known = keys.some((key) => asked.has(key));
    return (
      <TurnOnPage
        header={header}
        title={
          known ? `${together(keys)} ${keys.length === 1 ? "isn’t" : "aren’t"} on` : "One moment"
        }
        detail={known ? "The setup was canceled or ran out of time" : `Checking on ${app}`}
        art={<RunDay agents={keys} trigger={trigger} waiting />}
        footer={
          <>
            <PageButton label="Not now" onPress={close} />
            {known && (
              <PageButton
                primary
                label="Start again"
                onPress={() => router.replace(turnOnPath(keys))}
              />
            )}
          </>
        }
      >
        <Results agents={mine} firstRun={firstRun} now={now} />
      </TurnOnPage>
    );
  }

  const failed = mine.some((agent) => {
    const run = firstRun(agent);
    return run && runBroke(run, now);
  });
  const off = hosted(overview).filter(({ state, pending }) => state === "off" && !pending);
  const next = only?.nextRunAt;
  return (
    <TurnOnPage
      header={header}
      title={`${names} ${mine.length === 1 ? "is" : "are"} on`}
      detail={
        unstarted.length
          ? `${together(unstarted.map(({ agent }) => agent))} ${unstarted.length === 1 ? "hasn’t" : "haven’t"} started a first run yet`
          : running.length
            ? `${app} is doing the first ${running.length === 1 ? "run" : "runs"} now`
            : failed
              ? "The first run didn’t finish. The next one covers it again."
              : next
                ? `Next run at ${clockTime(next, now)}`
                : cadenceLine(trigger)
      }
      art={<RunDay agents={agents} trigger={trigger} waiting={false} />}
      footer={<PageButton primary label="Done" onPress={close} />}
    >
      <Results agents={mine} firstRun={firstRun} now={now} />
      {unstarted.length > 0 && (
        <>
          <SectionTitle title="What to check" />
          <RowGroup>
            <PageRow
              leading={<RowTile icon="comment" color={rowTone.gray} />}
              title={`Is ${app} asking you something?`}
              detail="Choose Always allow for nohmi, so runs don’t wait for you"
            />
          </RowGroup>
        </>
      )}
      {off.length > 0 && (
        <>
          <SectionTitle title="Turn on next" />
          <RowGroup>
            {off.map(({ agent }) => (
              <PageRow
                key={agent}
                leading={<AgentTile agent={agent} />}
                title={agentNames[agent]}
                detail={agentPitch[agent]}
                trailing={<TurnOnChip agent={agent} replace />}
              />
            ))}
          </RowGroup>
        </>
      )}
    </TurnOnPage>
  );
}

/** What the person does in the app that is setting something up, or checks when it is stuck. */
export function InApp({
  surface,
  stuck,
  trigger,
  count = 1,
}: {
  surface: AutomationHostSurface;
  stuck: boolean;
  trigger: Parameters<typeof cadenceLine>[0];
  count?: number;
}) {
  const app = surfaceNames[surface];
  return stuck ? (
    <>
      <SectionTitle title="What to check" />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="send" color={rowTone.gray} />}
          title="Did you press send?"
          detail={`The request waits in ${app} until you do`}
        />
        <PageRow
          leading={<RowTile icon="comment" color={rowTone.gray} />}
          title={`Is ${app} asking you something?`}
          detail="Answer it there and setup carries on"
        />
        <PageRow
          leading={<RowTile icon="agent" color={rowTone.gray} />}
          title={`Is nohmi connected in ${app}?`}
          detail="Check the connection"
          onPress={() => router.push("/settings/agents/setup")}
        />
      </RowGroup>
    </>
  ) : (
    <>
      <SectionTitle title={`In ${app}`} />
      <RowGroup>
        <PageRow
          leading={<RowTile icon="send" color={rowTone.gray} />}
          title={surface === "codex_desktop" ? "Paste the request and send" : "Press send"}
          detail={
            surface === "codex_desktop"
              ? "In a new chat, on your computer"
              : "The request is already typed"
          }
        />
        <PageRow
          leading={<RowTile icon="calendar" color={rowTone.gray} />}
          title={`Say yes to the ${count === 1 ? "schedule" : "schedules"}`}
          detail={`${cadenceLine(trigger)}${count === 1 ? "" : ", one for each"}`}
        />
        <PageRow
          leading={<RowTile icon="check" color={rowTone.gray} />}
          title="Choose Always allow for nohmi"
          detail="If it asks. A scheduled run can’t wait for you."
        />
      </RowGroup>
    </>
  );
}

function Results({
  agents,
  firstRun,
  now,
}: {
  agents: readonly HostedAgent[];
  firstRun: (agent: HostedAgent) => AgentOverviewAgent["lastRun"];
  now: Date;
}) {
  return (
    <>
      <SectionTitle title={agents.length === 1 ? "First run" : "First runs"} />
      <RowGroup>
        {agents.map((agent) => {
          const run = firstRun(agent);
          return (
            <PageRow
              key={agent.agent}
              leading={<AgentTile agent={agent.agent} />}
              title={agentNames[agent.agent]}
              detail={
                agent.pending || agent.state === "off"
                  ? "Not set up yet"
                  : (run?.summary ??
                    (!run
                      ? "Set up. The first run comes next."
                      : runBroke(run, now)
                        ? "It didn’t finish"
                        : run.finishedAt
                          ? "Finished"
                          : "Running now"))
              }
              value={run?.finishedAt ? clockTime(run.finishedAt, now) : undefined}
            />
          );
        })}
      </RowGroup>
    </>
  );
}

/** The button at the end of an agent's row while it is off. */
export function TurnOnChip({
  agent,
  replace = false,
}: {
  agent: HostedAgentKey;
  /** Already on a turn-on page, so the next one takes its place. */
  replace?: boolean;
}) {
  return (
    <View style={{ paddingRight: 14 }}>
      <PageChip
        on
        label="Turn on"
        accessibilityLabel={`Turn on ${agentNames[agent]}`}
        onPress={() =>
          replace ? router.replace(turnOnPath([agent])) : router.push(turnOnPath([agent]))
        }
      />
    </View>
  );
}

export function RequestText({ text }: { text: string }) {
  const t = useTheme();
  return (
    <RowGroup>
      <Text selectable style={{ color: t.ink, fontSize: 16, lineHeight: 23, padding: 18 }}>
        {text}
      </Text>
    </RowGroup>
  );
}
