import { ChatComposer } from "@/features/agent-chat/composer";

export function FinanceConversationComposer({
  text,
  onChange,
  onSubmit,
  disabled,
  pending,
  label = "Message",
}: {
  text: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  pending: boolean;
  label?: string;
}) {
  return (
    <ChatComposer
      text={text}
      onChange={onChange}
      onSubmit={onSubmit}
      maxLength={10000}
      label={label}
      placeholder={label === "Answer" ? "Answer this question…" : "Reply to your agent…"}
      descriptionId="finance-conversation-timing"
      sending={pending}
      disabled={disabled || !text.trim()}
      sendLabel={pending ? "Saving…" : label === "Message" ? "Send message" : "Save answer"}
    />
  );
}
