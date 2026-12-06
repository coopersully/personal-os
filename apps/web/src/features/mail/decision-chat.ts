import type { ManagedMailDecision } from "@personal-os/domain";
import { useEffect, useState } from "react";
export type MailDecisionTag = Pick<ManagedMailDecision, "threadId" | "version" | "title">;
export const mailDecisionChatEvent = "nohmi:mail-decision-chat";
declare global {
  interface Window {
    nohmiMailDecisionChat?: MailDecisionTag;
  }
}

export function tagDecision({ threadId, version, title }: MailDecisionTag) {
  const detail = { threadId, version, title };
  window.nohmiMailDecisionChat = detail;
  window.dispatchEvent(new CustomEvent(mailDecisionChatEvent, { detail }));
}

export function useMailDecisionTag() {
  const [tag, setTag] = useState<MailDecisionTag | undefined>(() => window.nohmiMailDecisionChat);
  useEffect(() => {
    const accept = () => {
      setTag(window.nohmiMailDecisionChat);
      delete window.nohmiMailDecisionChat;
    };
    if (window.nohmiMailDecisionChat) accept();
    window.addEventListener(mailDecisionChatEvent, accept);
    return () => window.removeEventListener(mailDecisionChatEvent, accept);
  }, []);
  return { tag, clearTag: () => setTag(undefined) };
}
export function decisionTagPrefix(tag: MailDecisionTag | undefined) {
  return tag
    ? `Mail decision: ${tag.title} [mail-decision:${tag.threadId}@${tag.version}]\n\n`
    : "";
}
