import { WorkspaceTabs } from "../../../components/workspace-tabs";
import { useAssistantBadge } from "../../../features/finances/conversation-unread";
import { useNeedsYouBadge } from "../../../features/finances/needs-you";
export default function Layout() {
  const unread = useAssistantBadge();
  const needsYou = useNeedsYouBadge();
  const badges = {
    ...(needsYou ? { index: needsYou } : {}),
    ...(unread ? { assistant: unread } : {}),
  };
  // No badge at all, rather than an empty set, when nothing waits or the counts are unknown.
  return (
    <WorkspaceTabs workspace="finances" badges={Object.keys(badges).length ? badges : undefined} />
  );
}
