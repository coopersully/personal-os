import { useLocalSearchParams } from "expo-router";
import { Conversation } from "../../../features/finances/conversation";
import { FinanceScreen } from "../../../features/finances/ui";

export default function SpecialistChat() {
  // `?message=<id>` opens the transcript at a referenced source message.
  const { message } = useLocalSearchParams<{ message?: string }>();
  return (
    <FinanceScreen title="Finance chat" scroll={false} browserPage>
      <Conversation key={message ?? "latest"} target={message} />
    </FinanceScreen>
  );
}
