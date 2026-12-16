import { chatMessageParts } from "@personal-os/client-features/navigation";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ReplyIcon } from "@/components/icons";
import {
  WorkspaceIcon,
  type WorkspaceId,
  workspaceIdForPath,
} from "@/components/workspace-identity";
import { MessageBubble } from "@/features/texting/message-bubble";
import { MessageMarkdown } from "@/features/texting/message-markdown";

export function hasChatContent(message: { text: string }) {
  return Boolean(message.text.trim());
}

export function ChatRecord({
  children,
  to,
  workspace = to ? workspaceIdForPath(to.split("?")[0] ?? "") : undefined,
}: {
  children: ReactNode;
  to?: string;
  workspace?: WorkspaceId;
}) {
  const content = (
    <>
      {workspace ? <WorkspaceIcon workspace={workspace} size="sm" /> : <ReplyIcon aria-hidden />}
      <span>{children}</span>
    </>
  );
  return to ? (
    <Link className="chat-record" to={to}>
      {content}
    </Link>
  ) : (
    <div className="chat-record">{content}</div>
  );
}

export function ChatMessage({
  text,
  human,
  system = false,
}: {
  text: string;
  human: boolean;
  system?: boolean;
}) {
  const { body, reference, destination, attachment } = chatMessageParts(text, human, system);
  return (
    <>
      {reference?.trim() && <ChatRecord>{reference}</ChatRecord>}
      {attachment?.tag && (
        <ChatRecord to={`/mail?thread=${encodeURIComponent(attachment.tag.id)}`}>
          {attachment.tag.subject}
        </ChatRecord>
      )}
      {body.trim() && (
        <MessageBubble human={human} system={system}>
          {human || system ? <p>{body}</p> : <MessageMarkdown text={body} />}
        </MessageBubble>
      )}
      {destination && <ChatRecord to={destination.path}>Open {destination.title}</ChatRecord>}
    </>
  );
}
