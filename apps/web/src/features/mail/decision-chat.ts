import {
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
} from "@personal-os/client-features/navigation";
import type { ManagedMailDecision } from "@personal-os/domain";
import { useEffect, useState } from "react";
export type MailDecisionTag = Pick<ManagedMailDecision, "threadId" | "version" | "title">;
declare global {
  interface Window {
    [mailDecisionChatGlobal]?: MailDecisionTag;
  }
}

export function tagDecision({ threadId, version, title }: MailDecisionTag) {
  const detail = { threadId, version, title };
  window[mailDecisionChatGlobal] = detail;
  window.dispatchEvent(new CustomEvent(mailDecisionChatEvent, { detail }));
}

export function useMailDecisionTag() {
  const [tag, setTag] = useState<MailDecisionTag | undefined>(() => window[mailDecisionChatGlobal]);
  useEffect(() => {
    const accept = () => {
      setTag(window[mailDecisionChatGlobal]);
      delete window[mailDecisionChatGlobal];
    };
    if (window[mailDecisionChatGlobal]) accept();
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
