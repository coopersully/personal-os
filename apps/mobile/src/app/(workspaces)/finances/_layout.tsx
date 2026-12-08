import { WorkspaceTabs } from "../../../components/workspace-tabs";
import { useAssistantBadge } from "../../../features/finances/conversation-unread";
import { useNeedsYouBadge } from "../../../features/finances/needs-you";
export default function Layout() {
  const unread = useAssistantBadge();
  const needsYou = useNeedsYouBadge();
  return (
    <WorkspaceTabs
      workspace="finances"
      badges={{
        ...(needsYou ? { index: needsYou } : {}),
        ...(unread ? { assistant: unread } : {}),
      }}
    />
  );
}
