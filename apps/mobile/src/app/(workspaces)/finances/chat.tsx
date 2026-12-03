import { Conversation } from "../../../features/finances/conversation";
import { FinanceScreen } from "../../../features/finances/ui";

export default function SpecialistChat() {
  return (
    <FinanceScreen title="Finance chat" scroll={false}>
      <Conversation />
    </FinanceScreen>
  );
}
