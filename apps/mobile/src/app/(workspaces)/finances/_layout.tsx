import { WorkspaceTabs } from "../../../components/workspace-tabs";
import { useAssistantBadge } from "../../../features/finances/conversation-unread";
import { useFinanceOpenSync } from "../../../features/finances/open-sync";
export default function Layout() {
  const unread = useAssistantBadge();
  useFinanceOpenSync();
  return <WorkspaceTabs workspace="finances" badges={unread ? { assistant: unread } : undefined} />;
}
