import type { TextMessage } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { ArrowUpIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { type ChatDecision, decisionReply } from "@/features/reviews/decision-reply";
import { DemoDecisions } from "@/features/reviews/demo-decisions";
import { ConversationView } from "./conversation-view";

export function isLocalChatDemo(email: string) {
  return (
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    email === "demo+full@nohmi.test"
  );
}

export function DemoConversation({ userId, timeZone }: { userId: string; timeZone: string }) {
  const [rows, setRows] = useState<TextMessage[]>([]);
  const [thinking, setThinking] = useState(false);
  const [queued, setQueued] = useState(false);
  const attempt = useRef<{ id: string; text: string; recordOnly?: boolean } | null>(null);
  const visibleDecision = useRef<ChatDecision>(null);
  const draftDecision = useRef<ChatDecision>(null);
  const [draft, setDraft] = useState("");
  const [online, setOnline] = useState(false);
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
  const history = useRef<HTMLDivElement>(null);
  const tail = rows.at(-1)?.id;
  useEffect(() => {
    if (tail && history.current) history.current.scrollTop = history.current.scrollHeight;
  }, [tail]);
  async function submit() {
    if (!online || sending || !draft.trim()) return;
    const message = draft.trim();
    const target = draftDecision.current;
    const side = target && decisionReply(message, target);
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
      if (!attempt.current || attempt.current.text !== message)
        attempt.current = {
          id: crypto.randomUUID(),
          text: message,
          ...(applied ? { recordOnly: true } : {}),
        };
      await api.postManagerMessage(attempt.current);
      attempt.current = null;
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
    <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 pb-3">
      <p className="text-xs text-muted-foreground">
        {online ? "Local demo · Claude" : "Local demo · Claude disconnected"}
      </p>
      <div ref={history} className="chat-scroll flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <ConversationView messages={rows} timeZone={timeZone} workspace={undefined} />
        <DemoDecisions replyRef={visibleDecision} stack chat userId={userId} timeZone={timeZone} />
        {queued && !thinking && (
          <p role="status" className="text-xs text-muted-foreground">
            Waiting for your agent…
          </p>
        )}
        {thinking && (
          <p role="status" className="py-2 text-xs text-muted-foreground">
            ••• Agent is thinking…
          </p>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <InputGroup className="chat-composer">
          <InputGroupTextarea
            aria-label="Reply to your agent"
            maxLength={1600}
            placeholder="Reply to your agent…"
            value={draft}
            disabled={sending}
            onChange={(e) => {
              if (!draft.trim()) draftDecision.current = visibleDecision.current;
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
  );
}
