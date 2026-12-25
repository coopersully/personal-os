import { useLocalSearchParams } from "expo-router";
import { hasPictures } from "../../../components/picture-screen";
import { FinanceAssistantScreen } from "../../../features/finances/assistant";
import { Conversation } from "../../../features/finances/conversation";
import { FinanceScreen } from "../../../features/finances/ui";

export default function SpecialistChat() {
  // `?message=<id>` opens the transcript at a referenced source message.
  const { message } = useLocalSearchParams<{ message?: string }>();
  // On iPhone this is the same page as Ask Finances.
  if (hasPictures) return <FinanceAssistantScreen message={message} />;
  return (
    <FinanceScreen title="Finance chat" scroll={false} browserPage>
      <Conversation key={message ?? "latest"} target={message} />
    </FinanceScreen>
  );
}
