import { useLocalSearchParams } from "expo-router";
import { hasPictures } from "../../../components/picture-screen";
import { FinanceAssistantScreen } from "../../../features/finances/assistant";
import { Conversation } from "../../../features/finances/conversation";

export default function FinancesChat() {
  // `?message=<id>` opens the transcript at a referenced source message.
  const { message } = useLocalSearchParams<{ message?: string }>();
  // On iPhone the page's "…" also leads to reviews and what changed.
  if (hasPictures) return <FinanceAssistantScreen message={message} />;
  return <Conversation key={message ?? "latest"} target={message} />;
}
