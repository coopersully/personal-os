import { Screen } from "../../../components/screen";
import { ManagerConversation } from "../../../features/manager/conversation";

export default function MailAgentChat() {
  return (
    <Screen chrome tabBar scroll={false}>
      <ManagerConversation workspace="mail" />
    </Screen>
  );
}
