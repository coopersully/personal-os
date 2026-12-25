import type { AgentOverviewAgent, WorkspaceAgentKey } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { useMemo } from "react";
import { View } from "react-native";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useWorkspaceHeader } from "../../components/header-page";
import { PictureScreen } from "../../components/picture-screen";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { awayZone, useRereadInZone } from "../calendar/shown-zone";
import { PageRow, RowButton, RowGroup, SectionTitle } from "../tasks/page-parts";
import {
  agentLine,
  agentNames,
  nightDetail,
  nightTitle,
  runTime,
  upkeepAgents,
} from "./agent-activity";
import { agentPitch, isHosted, TurnOnChip } from "./agent-turn-on";
import { AgentsNight, nightHeight, nightLabel, nightPalette, nightRows } from "./agents-night";
import { useAgentOverview } from "./overview-data";
import { LoadState } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

export const upkeepPath = (agent: WorkspaceAgentKey) =>
  `/settings/agents/upkeep?agent=${agent}` as Href;

/** What every agent did through the night, and the way into each one. */
export function AgentsOverviewScreen() {
  const { state, session } = useAuth();
  return state.user ? (
    <WorkspaceChrome place="agents">
      <Overview key={`${state.user.id}:${session.epoch()}`} />
    </WorkspaceChrome>
  ) : null;
}

function Overview() {
  const t = useTheme();
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  const overview = useAgentOverview();
  const glance = useQuery({
    queryKey: ["today", state.user?.id, "glance"],
    queryFn: () => session.api().getTodayGlance(awayZone(state.user?.planningTimezone)),
    enabled: access.full,
    staleTime: 60_000,
    meta: { scopedReadFeedback: true },
  });
  useRereadInZone(glance.data?.timeZone, glance.refetch);
  const open = (path: string) => () => router.push(path as Href);
  useWorkspaceHeader({
    menu: [
      ...(access.full
        ? [
            {
              id: "activity",
              label: "Activity",
              icon: "history" as const,
              onPress: open("/settings/activity"),
            },
          ]
        : []),
      {
        id: "connect",
        label: "Connect an agent",
        icon: "add",
        onPress: open("/settings/agents/setup"),
      },
      {
        id: "connected",
        label: "Connected agents",
        icon: "agent",
        onPress: open("/settings/agents/connected"),
      },
      {
        id: "reviews",
        label: "Reviews",
        icon: "check",
        onPress: open("/settings/agents/reviews"),
      },
      {
        id: "access",
        label: "What agents can do",
        icon: "profile",
        onPress: open("/settings/agents/access"),
      },
      {
        id: "policy",
        label: "Review policy",
        icon: "attention",
        onPress: open("/settings/agents/policy"),
      },
    ],
  });
  const data = overview.data;
  // Times are read against the moment they were fetched, so nothing drifts while the page is open.
  const now = useMemo(() => new Date(data?.asOf ?? Date.now()), [data?.asOf]);
  const rows = data ? nightRows(data) : [];
  const questions = glance.data && (glance.data.decisions ?? glance.data.needsYou).length;
  const byKey = new Map(data?.agents.map((agent) => [agent.agent, agent]));
  const coordinator = byKey.get("coordinator");
  const upkeep = upkeepAgents.flatMap((key) => {
    const agent = byKey.get(key);
    return agent && access.includes(key) ? [agent] : [];
  });
  const row = (agent: AgentOverviewAgent) => {
    const { agent: key, state: status, lastRunAt } = agent;
    const hosted = isHosted(key) ? key : null;
    const offered = status === "off" && !agent.pending;
    const line =
      offered && hosted
        ? agentPitch[hosted]
        : offered
          ? "Sorts charges, watches the budget"
          : data
            ? agentLine(data, agent, now)
            : "";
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
        detail={line}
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
  // Finances turns on from its own page, where its rules about money are set too.
  const offHosted = [...(coordinator && access.full ? [coordinator] : []), ...upkeep].flatMap(
    ({ agent, state: status, pending }) =>
      status === "off" && !pending && isHosted(agent) ? [agent] : [],
  );
  return (
    <PictureScreen
      tabBar={false}
      refreshScope={["settings", "today"]}
      picture={{
        palette: nightPalette,
        title: data
          ? nightTitle(data, now)
          : overview.isError
            ? "Agents"
            : "Checking on your agents",
        detail: data
          ? nightDetail(data, questions)
          : overview.isError
            ? "Their history didn’t load."
            : undefined,
        art: data && rows.length > 0 && <AgentsNight overview={data} />,
        artHeight: data && rows.length > 0 ? nightHeight(rows.length) : 40,
        artLabel: data && rows.length ? nightLabel(data) : undefined,
      }}
    >
      {data ? (
        <>
          {coordinator && access.full && <RowGroup>{row(coordinator)}</RowGroup>}
          {upkeep.length > 0 && (
            <>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <SectionTitle title="Upkeep" />
                {offHosted.length > 1 && (
                  <RowButton
                    label="Turn on all"
                    accessibilityLabel={`Turn on all ${offHosted.length}`}
                    onPress={() => router.push(turnOnPath(offHosted))}
                  />
                )}
              </View>
              <RowGroup>{upkeep.map(row)}</RowGroup>
            </>
          )}
        </>
      ) : (
        <LoadState query={overview} label="Loading agents" />
      )}
    </PictureScreen>
  );
}
