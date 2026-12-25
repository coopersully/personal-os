import { type AgentPlatform, hostedAgentKeys, workspaceAgentKeys } from "@personal-os/domain";
import { type Href, router, Stack } from "expo-router";
import { useState } from "react";
import { Share, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import { RowTile } from "../../components/forms/row-look";
import { Icon } from "../../components/icons";
import { useWorkspaceAccess } from "../../navigation/access";
import { useTheme, withAlpha } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { upkeepAgents } from "./agent-activity";
import { platformLabels } from "./agent-copy";
import { useSettingsResource } from "./data";
import { useAgentOverview } from "./overview-data";
import { LoadState, PageButton, PhonePage } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

/** What a set of permissions lets an agent do in one workspace. */
export function workspacePower(scopes: ReadonlySet<string>, workspace: string) {
  if (!scopes.has(`${workspace}:read`)) return null;
  const act = scopes.has(`${workspace}:write`);
  const base = act ? "Read and act" : "Read only";
  // Sending needs a permission of its own, so its absence is a promise nohmi keeps.
  return workspace === "mail" && !scopes.has("mail:execute")
    ? `${base}. Never sends without you.`
    : base;
}
const words = ["no", "one", "two", "three", "four"];
/** "Read and act, in four workspaces". */
export function reachLine(scopes: ReadonlySet<string>) {
  const seen = upkeepAgents.filter((key) => scopes.has(`${key}:read`));
  if (!seen.length) return "Nothing chosen yet";
  const act = seen.some((key) => scopes.has(`${key}:write`));
  return `${act ? "Read and act" : "Read only"}, in ${words[seen.length]} ${seen.length === 1 ? "workspace" : "workspaces"}`;
}

export function ConnectAgentScreen() {
  const { state, session } = useAuth();
  return state.user ? <Connect key={`${state.user.id}:${session.epoch()}`} /> : null;
}

/** Three steps from no agent to every workspace looking after itself, each with its real state. */
function Connect() {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const directory = useSettingsResource("agent-directory", (api) => api.listAgentAccounts());
  const guide = useSettingsResource("agent-guide", (api) => api.getAgentConnectionGuide());
  const overview = useAgentOverview();
  const [chosen, setChosen] = useState<AgentPlatform | null>(null);
  const open = (path: string) => () => router.push(path as Href);

  const connections = (directory.data?.connections ?? []).filter(({ active }) => active);
  const platformOf = (id: string | null) =>
    directory.data?.accounts.find((account) => account.id === id)?.platform;
  const platform =
    chosen ??
    (connections.some(({ agentAccountId }) => platformOf(agentAccountId) === "claude")
      ? "claude"
      : connections.some(({ agentAccountId }) => platformOf(agentAccountId) === "codex")
        ? "codex"
        : "claude");
  const name = platformLabels[platform];
  const other = platform === "claude" ? "codex" : "claude";
  const own = connections.filter(
    ({ agentAccountId }) => platformOf(agentAccountId ?? null) === platform,
  );
  const scopes = new Set<string>(own.flatMap((connection) => connection.scopes));
  const surface = platform === "codex" ? "codex_desktop" : "claude_code_routine";
  const wanted = workspaceAgentKeys.filter((key) =>
    key === "coordinator" ? access.full : access.includes(key),
  ).length;
  const on = (overview.data?.agents ?? []).filter(
    (agent) => agent.state !== "off" && agent.surface === surface,
  ).length;
  const done = {
    added: own.length > 0,
    sees: upkeepAgents.some((key) => scopes.has(`${key}:read`)),
    upkeep: on >= wanted,
  };

  const share = (message: string | undefined) => () => {
    if (!message) return;
    void Share.share({ message }).catch(() =>
      actionToast("Couldn’t share it").error("Try again in a moment."),
    );
  };
  const address = share(guide.data?.mcpUrl);
  const left = hostedAgentKeys.filter(
    (key) =>
      (key === "coordinator" ? access.full : access.includes(key)) &&
      overview.data?.agents.some(({ agent, state: status }) => agent === key && status === "off"),
  );
  // Finances turns on from its own page, so it comes once the others are on.
  const turnOn = () =>
    router.push(left.length ? turnOnPath(left) : ("/finance-automations" as Href));
  const failed = [directory, guide, overview].find((query) => query.isError);
  const ready = directory.data && guide.data && overview.data;
  return (
    <PhonePage
      refreshScope={["settings"]}
      footer={
        ready && (
          <>
            <PageButton label="Later" onPress={() => router.back()} />
            {!done.added ? (
              <PageButton primary label="Share address" onPress={address} />
            ) : done.upkeep ? (
              <PageButton primary label="See agents" onPress={open("/settings/agents")} />
            ) : (
              <PageButton primary label="Turn on" onPress={turnOn} />
            )}
          </>
        )
      }
    >
      <Stack.Screen
        options={{
          title: `Connect ${name}`,
          ...editorActionsOptions(
            "More",
            [
              {
                id: "other",
                label: `Connect ${platformLabels[other]} instead`,
                icon: "agent",
                onPress: () => setChosen(other),
              },
              {
                id: "guide",
                label: "Setup details",
                icon: "note",
                onPress: open("/settings/agents/guide"),
              },
              {
                id: "connected",
                label: "Connected agents",
                icon: "people",
                onPress: open("/settings/agents/connected"),
              },
            ],
            t,
          ),
        }}
      />
      <PageTitle title={ready && done.added && done.upkeep ? "All set" : "Three steps"} />
      {!ready ? (
        <LoadState
          label="Loading setup"
          query={{
            isError: !!failed,
            refetch: () => {
              for (const query of [directory, guide, overview])
                if (query.isError) void query.refetch();
            },
          }}
        />
      ) : (
        <>
          <RowGroup>
            <Step
              done={done.added}
              title={`Add nohmi in ${name}`}
              detail={done.added ? "Done" : `Share the address, then add it in ${name}`}
              onPress={address}
            />
            <Step
              done={done.sees}
              title="Choose what it can see"
              detail={done.added ? reachLine(scopes) : `${name} asks when you add nohmi`}
              onPress={open("/settings/agents/access")}
            />
            <Step
              done={done.upkeep}
              title="Turn on upkeep"
              detail={
                done.upkeep
                  ? "Done"
                  : on
                    ? `${on} of ${wanted} on in ${name}`
                    : `Creates ${wanted} scheduled ${wanted === 1 ? "run" : "runs"} in ${name}`
              }
              onPress={turnOn}
            />
          </RowGroup>
          {done.added && (
            <>
              <SectionTitle title="What it can do" />
              <RowGroup>
                {(["finances", "mail", "tasks", "calendar"] as const)
                  .filter(access.includes)
                  .map((key) => (
                    <PageRow
                      key={key}
                      leading={<RowTile icon={key} color={t[key]} />}
                      title={key.charAt(0).toUpperCase() + key.slice(1)}
                      detail={workspacePower(scopes, key) ?? "Can’t see it"}
                      onPress={open("/settings/agents/access")}
                    />
                  ))}
              </RowGroup>
            </>
          )}
        </>
      )}
    </PhonePage>
  );
}

function Step({
  done,
  title,
  detail,
  onPress,
}: {
  done: boolean;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <PageRow
      leading={
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: done ? 0 : 2,
            borderColor: withAlpha(t.ink, 0.15),
            backgroundColor: done ? t.primary : undefined,
          }}
        >
          {done && <Icon name="save" size={16} color={t.onPrimary} />}
        </View>
      }
      title={title}
      detail={detail}
      accessibilityLabel={`${title}, ${done ? "done" : "not done"}`}
      onPress={onPress}
    />
  );
}
