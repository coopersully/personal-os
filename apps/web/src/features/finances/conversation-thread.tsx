import { financeReferenceLabel } from "@personal-os/client-features/finance";
import type { FinanceConversationMessage } from "@personal-os/domain";
import { useEffect, useMemo, useRef } from "react";
import { ChatMessage, ChatRecord, hasChatContent } from "@/features/agent-chat/chat-message";

const referenceRoutes = {
  transaction: ["View transaction", "/finances/transactions?transactionId="],
  account: ["View account", "/finances/accounts?accountId="],
  contextual_question: ["View contextual question", "/finances/chat?question="],
  review_case: ["View review case", "/finances/review/legacy?item="],
  budget_plan: ["View budget proposal", "/finances/plan?planId="],
  review_batch: ["Review grouped decisions", "/finances/chat?batch="],
} as const;

export function FinanceConversationThread({
  messages: history,
  onRendered,
  targetMessageId = null,
}: {
  messages: FinanceConversationMessage[];
  onRendered: (sequence: string) => void;
  targetMessageId?: string | null;
}) {
  const messages = useMemo(
    () =>
      history.filter(
        (m) =>
          hasChatContent(m) || m.recordRefs.some((ref) => Object.hasOwn(referenceRoutes, ref.kind)),
      ),
    [history],
  );
  const root = useRef<HTMLOListElement>(null);
  const focusedTarget = useRef<string | null>(null);
  useEffect(() => {
    if (!targetMessageId) {
      focusedTarget.current = null;
      return;
    }
    if (
      focusedTarget.current === targetMessageId ||
      !messages.some((message) => message.id === targetMessageId)
    )
      return;
    const element = Array.from(root.current?.children ?? []).find(
      (child) => (child as HTMLElement).dataset.messageId === targetMessageId,
    ) as HTMLElement | undefined;
    if (!element) return;
    element.scrollIntoView?.({ block: "center" });
    element.focus({ preventScroll: true });
    focusedTarget.current = targetMessageId;
  }, [targetMessageId, messages]);
  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (document.visibilityState !== "visible") return;
        for (const entry of entries) {
          const sequence = (entry.target as HTMLElement).dataset.sequence;
          if (entry.isIntersecting && sequence) onRendered(sequence);
        }
      },
      { threshold: 0 },
    );
    for (const message of messages) {
      const element = root.current.querySelector(`[data-sequence="${message.sequence}"]`);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [messages, onRendered]);
  if (!messages.length) return null;
  return (
    <ol
      ref={root}
      aria-label="Finance conversation"
      className="chat-history flex min-w-0 flex-col gap-3"
    >
      {messages.map((message) => (
        <li
          key={message.id}
          data-message-id={message.id}
          data-sequence={message.sequence}
          tabIndex={-1}
          aria-current={message.id === targetMessageId ? "true" : undefined}
          aria-label={message.id === targetMessageId ? "Source message" : undefined}
          className="min-w-0"
        >
          <article
            aria-label={message.authorKind === "user" ? "Your message" : "Agent message"}
            className={`flex min-w-0 flex-col gap-1 ${message.authorKind === "user" ? "items-end" : "items-start"}`}
          >
            {message.id === targetMessageId ? (
              <p className="text-sm font-medium">Source message</p>
            ) : null}
            <ChatMessage human={message.authorKind === "user"} text={message.text} />
            {message.recordRefs.map((ref) => {
              // Reference kinds this client cannot open yet are omitted, never linked nowhere.
              if (!Object.hasOwn(referenceRoutes, ref.kind)) return null;
              const [label, route] = referenceRoutes[ref.kind as keyof typeof referenceRoutes];
              return (
                <ChatRecord
                  key={`${ref.kind}:${ref.id}${ref.kind === "budget_plan" ? `:${ref.budgetVersionId}` : ""}`}
                  to={`${route}${encodeURIComponent(ref.id)}${ref.kind === "budget_plan" ? `&versionId=${encodeURIComponent(ref.budgetVersionId)}` : ""}`}
                >
                  {financeReferenceLabel(ref, message.recordRefs, label)}
                </ChatRecord>
              );
            })}
            <time className="px-1 text-xs text-muted-foreground" dateTime={message.createdAt}>
              {new Date(message.createdAt).toLocaleString()}
            </time>
          </article>
        </li>
      ))}
    </ol>
  );
}
