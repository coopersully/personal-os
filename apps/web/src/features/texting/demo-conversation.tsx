import { type AgentAccessDomain, nextAgentCheckLabel, type TextMessage } from "@personal-os/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { ArrowUpIcon, ChevronDownIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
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
  const [domain, setDomain] = useState<AgentAccessDomain | null>(null);
  const [count, setCount] = useState(0);
  const updateDecision = useCallback((value: AgentAccessDomain | null, size: number) => {
    setDomain(value);
    setCount(size);
  }, []);
  const [linked, setLinked] = useState(() => !(embedded && hasGlass()));
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function refresh() {
      try {
        const page = await api.getManagerConversation(timeZone);
        if (active) {
          setRows(page.messages);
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
    <div className="demo-conversation mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 pb-3">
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
      <div
        className="chat-decision-group flex max-h-[65%] min-h-0 flex-col rounded-xl"
        style={
          domain && linked && !hasGlass()
            ? { border: `1px solid var(--workspace-${domain}-accent)` }
            : undefined
        }
      >
        {domain && (
          <Button
            variant="ghost"
            size="sm"
            className="chat-decision-toggle w-full justify-between text-muted-foreground"
            disabled={sending || !!attempt.current}
            aria-expanded={linked}
            onClick={() => {
              draftDecision.current = linked ? null : visibleDecision.current;
              setLinked(!linked);
            }}
          >
            {count === 1 ? "1 item needs your decision" : `${count} items need your decision`}
            <ChevronDownIcon className={linked ? "rotate-180" : undefined} />
          </Button>
        )}
        <div
          data-chat-decisions=""
          hidden={!!domain && !linked}
          data-fading-scroll=""
          className={`min-h-0 overflow-y-auto ${domain && linked ? "[&_.decision-card]:border-0" : ""}`}
        >
          <DemoDecisions
            replyRef={visibleDecision}
            onDecision={updateDecision}
            stack
            chat
            userId={userId}
            timeZone={timeZone}
          />
        </div>
        <form
          data-sending={sending || undefined}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {tag && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={clearTag}
              aria-label={`Unlink ${tag.title}`}
            >
              {tag.title} ×
            </Button>
          )}
          <InputGroup className="chat-composer">
            <InputGroupTextarea
              aria-label="Reply to your agent"
              maxLength={1600 - prefix.length}
              placeholder="Reply to your agent…"
              value={draft}
              disabled={sending}
              onChange={(e) => {
                attempt.current = null;
                if (!draft.trim()) draftDecision.current = linked ? visibleDecision.current : null;
                setDraft(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <InputGroupAddon align="block-end" className="justify-end">
              <Button
                type="submit"
                size="icon-sm"
                aria-label="Send message"
                disabled={!online || sending || !draft.trim()}
              >
                <ArrowUpIcon />
              </Button>
            </InputGroupAddon>
          </InputGroup>
        </form>
      </div>
    </div>
  );
}
