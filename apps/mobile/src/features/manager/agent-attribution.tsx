import { type WorkspaceAgentKey, workspaceAgentKeys, workspaceAgents } from "@personal-os/domain";
import { Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";

/** Who answered an agent message in a workspace channel. */
export type AgentAttribution = { author: string; answeredBy?: string | null };

const names: Record<WorkspaceAgentKey, string> = {
  finances: "Finances",
  mail: "Mail",
  tasks: "Tasks",
  calendar: "Calendar",
  coordinator: "nohmi",
};

/**
 * The identity an agent message speaks as and, when known, the run that answered.
 * Each workspace has one voice ("Mail"); the run is only a quiet label (brand kit).
 */
export function agentAttribution({ author, answeredBy }: AgentAttribution) {
  const key = workspaceAgentKeys.find((agent) => workspaceAgents[agent].name === author);
  const name = key ? names[key] : author;
  const icon: IconName = key && key !== "coordinator" ? key : "agent";
  const run = answeredBy?.trim() || null;
  return {
    key: key ?? null,
    name,
    icon,
    run,
    label: run ? `${name}, answered by ${run}` : name,
  };
}

/** The agent's identity above its message; its label also names the run for screen readers. */
export function AgentByline({ author, answeredBy }: AgentAttribution) {
  const theme = useTheme();
  const who = agentAttribution({ author, answeredBy });
  const color = who.key ? workspaceColor(theme, who.key) : theme.secondary;
  return (
    <View
      accessible
      accessibilityLabel={who.label}
      style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 4 }}
    >
      <Icon name={who.icon} size={13} color={color} />
      <Text style={{ fontSize: 12, fontWeight: "600", color: theme.ink }}>{who.name}</Text>
    </View>
  );
}

/** The quiet label under an agent reply naming the run that answered. Read once, in the byline. */
export function AnsweredByLabel({ answeredBy }: { answeredBy?: string | null }) {
  const theme = useTheme();
  const run = answeredBy?.trim();
  if (!run) return null;
  return (
    <Text
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      numberOfLines={1}
      style={{ fontSize: 12, color: theme.secondary, paddingHorizontal: 4 }}
    >
      Answered by {run}
    </Text>
  );
}
