import { type AgentAccessDomain, nextAgentCheckLabel, type TextMessage } from "@personal-os/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { hasChatContent } from "@/features/agent-chat/chat-message";
import { ChatComposer, DecisionTab } from "@/features/agent-chat/composer";
import { useChatScroll } from "@/features/agent-chat/use-chat-scroll";
import { hasGlass } from "@/features/desktop/glass";
import { decisionTagPrefix, useMailDecisionTag } from "@/features/mail/decision-chat";
import { type ChatDecision, decisionReply } from "@/features/reviews/decision-reply";
import { DemoDecisions } from "@/features/reviews/demo-decisions";
import { AgentWaitStatus, ConversationView } from "./conversation-view";

export function isLocalChatDemo(email: string) {
  return (
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    email === "demo+full@nohmi.test"
  );
}

export function DemoConversation({
  userId,
  timeZone,
  embedded = false,
}: {
  userId: string;
  timeZone: string;
  embedded?: boolean;
}) {
  const [rows, setRows] = useState<TextMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [nextCheckAt, setNextCheckAt] = useState<string>();
  const [queued, setQueued] = useState(false);
  const attempt = useRef<{ id: string; text: string; recordOnly?: boolean } | null>(null);
  const visibleDecision = useRef<ChatDecision>(null);
  const draftDecision = useRef<ChatDecision>(null);
  const { tag, clearTag } = useMailDecisionTag();
  const prefix = decisionTagPrefix(tag);
  const [draft, setDraft] = useState("");
  const [online, setOnline] = useState(false);
  const [linked, setLinked] = useState(() => !(embedded && hasGlass()));
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const page = await api.getManagerConversation(timeZone);
        if (active) {
          setRows(page.messages.filter(hasChatContent));
          setThinking(page.thinking);
          setQueued(page.queued > 0);
          setNextCheckAt(page.nextCheckAt);
          setOnline(page.ready);
        }
      } catch {
        if (active) setOnline(false);
      } finally {
        if (active) timer = window.setTimeout(refresh, 1500);
      }
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [timeZone]);
  const history = useChatScroll<HTMLDivElement>(rows[0]?.id, rows.at(-1)?.id, thinking || sending);
  async function submit() {
    if (!online || sending || !draft.trim()) return;
    const message = draft.trim();
    const target = tag ? null : draftDecision.current;
    const payload = target
      ? `Decision: ${target.title.slice(0, 180)} [${target.id}]\n\n${message}`
      : prefix + message;
    if (payload.length > 1600 && !attempt.current) {
      toast.info("Shorten your reply or unlink the decision.");
      return;
    }
    const side = !attempt.current && target && decisionReply(message, target);
    let applied = false;
    if (side && target) {
      const current = visibleDecision.current;
      if (current?.id !== target.id || current[side] !== target[side]) {
        toast.error("The decision changed. Start a new reply for the current card.");
        return;
      }
      if (!current.run(side)) {
        toast.error("This decision is busy. Try again in a moment.");
        return;
      }
      applied = true;
      draftDecision.current = null;
    }
    setSending(true);
    try {
      if (!attempt.current)
        attempt.current = {
          id: crypto.randomUUID(),
          text: payload,
          ...(applied ? { recordOnly: true } : {}),
        };
      await api.postManagerMessage(attempt.current);
      attempt.current = null;
      clearTag();
      setDraft("");
      draftDecision.current = null;
    } catch {
      toast.error(
        applied
          ? "Couldn’t add your choice to the chat history."
          : "Couldn’t send the demo message.",
      );
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="demo-conversation mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        {online ? "Local demo · Claude" : "Local demo · Claude disconnected"}
      </p>
      <div ref={history} className="chat-scroll flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <ConversationView messages={rows} timeZone={timeZone} workspace={undefined} />
        {(queued || thinking) && (
          <AgentWaitStatus
            active={thinking}
            label={thinking ? "Agent is thinking…" : "Waiting for your agent…"}
            nextCheck={thinking ? null : nextAgentCheckLabel(nextCheckAt, timeZone)}
          />
        )}
      </div>
      <ChatComposer
        text={draft}
        maxLength={1600 - prefix.length}
        onSubmit={() => void submit()}
        disabled={!online || !draft.trim()}
        sending={sending}
        attachment={
          tag ? { title: tag.title, label: `Unlink ${tag.title}`, remove: clearTag } : undefined
        }
        onChange={(value) => {
          attempt.current = null;
          if (!draft.trim()) draftDecision.current = linked ? visibleDecision.current : null;
          setDraft(value);
        }}
      >
        <DemoChatReviews
          userId={userId}
          timeZone={timeZone}
          replyRef={visibleDecision}
          expanded={linked}
          disabled={sending || !!attempt.current}
          toggle={() => {
            draftDecision.current = linked ? null : visibleDecision.current;
            setLinked(!linked);
          }}
        />
      </ChatComposer>
    </div>
  );
}

export function DemoChatReviews({
  userId,
  timeZone,
  expanded,
  toggle,
  replyRef,
  disabled = false,
}: {
  userId: string;
  timeZone: string;
  expanded?: boolean;
  toggle?: () => void;
  replyRef?: React.Ref<ChatDecision>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const linked = expanded ?? open;
  const [domain, setDomain] = useState<AgentAccessDomain | null>(null);
  const [count, setCount] = useState(0);
  const updateDecision = useCallback((value: AgentAccessDomain | null, size: number) => {
    setDomain(value);
    setCount(size);
  }, []);
  return (
    <>
      {domain && (
        <DecisionTab
          disabled={disabled}
          expanded={linked}
          onClick={toggle ?? (() => setOpen(!open))}
        >
          {count === 1 ? "1 item needs your decision" : `${count} items need your decision`}
        </DecisionTab>
      )}
      <div
        data-chat-decisions=""
        hidden={!!domain && !linked}
        data-fading-scroll=""
        className={`min-h-0 overflow-y-auto ${domain && linked ? "[&_.decision-card]:border-0" : ""}`}
      >
        <DemoDecisions
          {...(replyRef ? { replyRef } : {})}
          onDecision={updateDecision}
          stack
          chat
          userId={userId}
          timeZone={timeZone}
        />
      </div>
    </>
  );
}
