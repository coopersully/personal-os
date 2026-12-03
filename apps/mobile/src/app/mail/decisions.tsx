import { useLocalSearchParams } from "expo-router";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";

export default function MailDecisionsRoute() {
  const { thread } = useLocalSearchParams<{ thread?: string }>();
  return <WorkspaceDecisions workspace="mail" preferredMailThread={thread} list={!thread} />;
}
