import { LegacyMessagesRedirect } from "../features/manager/legacy-messages";

/**
 * In the browser `/messages` is the canonical conversation (inventory B-3), so the legacy
 * `/agent-chat` bookmark is replaced with it. The iPhone keeps `/agent-chat` as its stack screen.
 */
export default function AgentChatBookmark() {
  return <LegacyMessagesRedirect />;
}
