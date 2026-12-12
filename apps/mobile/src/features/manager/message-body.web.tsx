import { MessageMarkdown } from "@personal-os/web/message-markdown";
export function MessageBody({ text, mine, color }: { text: string; mine: boolean; color: string }) {
  return (
    <div
      style={{
        color,
        textTransform: "none",
        fontSize: 14,
        lineHeight: "21px",
        overflowWrap: "anywhere",
        minWidth: 0,
        maxWidth: "100%",
      }}
    >
      {mine ? (
        <span style={{ whiteSpace: "pre-wrap" }}>{text}</span>
      ) : (
        <MessageMarkdown text={text} />
      )}
    </div>
  );
}
