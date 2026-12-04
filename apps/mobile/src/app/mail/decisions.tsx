import { Redirect, useLocalSearchParams } from "expo-router";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { useMailUpkeep } from "../../features/mail/data";

export default function MailDecisionsRoute() {
  const { thread } = useLocalSearchParams<{ thread?: string }>();
  const hosts = useMailUpkeep();
  if (hosts.isPending) return null;
  if (!hosts.data?.schedules.some((s) => s.state === "active")) return <Redirect href="/mail" />;
  return <WorkspaceDecisions workspace="mail" preferredMailThread={thread} />;
}
