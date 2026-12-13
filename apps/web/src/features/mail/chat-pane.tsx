import { useInfiniteQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { ArrowUpIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { useChatScroll } from "@/features/agent-chat/use-chat-scroll";
import { hasGlass } from "@/features/desktop/glass";
import { MessageBubble } from "@/features/texting/message-bubble";
import { decisionTagPrefix, useMailDecisionTag } from "./decision-chat";

export function MailChatPane({ ownerId, timeZone }: { ownerId: string; timeZone: string }) {
  const history = useInfiniteQuery({
    queryKey: ["workspace-chat", ownerId, "mail"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api.getManagerConversation(timeZone, pageParam, "mail"),
    getNextPageParam: (page) => page.before ?? undefined,
    refetchInterval: 5000,
  });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const attempt = useRef<{ id: string; text: string } | null>(null);
  const busy = useRef(false);
  const { tag, clearTag } = useMailDecisionTag();
  const payload = (decisionTagPrefix(tag) + draft.trim()).trim();
  async function send() {
    if (!payload || busy.current) return;
    busy.current = true;
    setSending(true);
    const notice = toast.loading("Saving message…");
    try {
      if (attempt.current?.text !== payload)
        attempt.current = { id: crypto.randomUUID(), text: payload };
      await api.postManagerMessage({ ...attempt.current, workspace: "mail" });
      setDraft("");
      clearTag();
      attempt.current = null;
      toast.success("Message saved for Mail", { id: notice });
      await history.refetch();
    } catch {
      toast.error("Couldn’t confirm delivery. Send again to retry.", { id: notice });
    } finally {
      busy.current = false;
      setSending(false);
    }
  }
  const pages = history.data?.pages ?? [];
  const messages = pages
    .slice()
    .reverse()
    .flatMap((page) => page.messages);
  const scroll = useChatScroll<HTMLDivElement>(messages[0]?.id, messages.at(-1)?.id, sending);
  return (
    <section aria-label="Mail chat" className="flex h-full min-h-0 flex-col gap-3 p-4">
      <h2 className="mail-chat-heading font-semibold">Mail chat</h2>
      <div ref={scroll} className="chat-scroll flex min-h-0 flex-1 flex-col gap-3" role="log">
        {history.hasNextPage && (
          <Button
            variant="ghost"
            disabled={history.isFetchingNextPage}
            onClick={() => void history.fetchNextPage()}
          >
            Earlier messages
          </Button>
        )}
        {history.isPending && <p>Loading conversation…</p>}
        {history.isError && (
          <Button variant="ghost" onClick={() => void history.refetch()}>
            Retry conversation
          </Button>
        )}
        {messages.map((message) => (
          <MessageBubble key={message.id} human={message.direction === "inbound"}>
            <span className="sr-only">{message.direction === "inbound" ? "You" : "Mail"}</span>
            {message.text}
          </MessageBubble>
        ))}
        {!!pages[0]?.queued && (
          <p role="status" className="text-sm text-muted-foreground">
            {pages[0].upkeepConnected
              ? "Queued for your Mail agent’s next check, or sooner if it’s available."
              : "Message saved. Add an agent to get replies."}
          </p>
        )}
      </div>
      <form
        data-sending={sending || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <InputGroup className={hasGlass() ? "chat-composer" : undefined}>
          {tag && (
            <InputGroupAddon align="block-start">
              <Button
                disabled={sending}
                variant="secondary"
                type="button"
                onClick={clearTag}
                aria-label={`Remove ${tag.title}`}
              >
                {tag.title} ×
              </Button>
            </InputGroupAddon>
          )}
          <InputGroupTextarea
            aria-label="Message Mail"
            placeholder="Message Mail"
            maxLength={1600}
            disabled={sending}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <InputGroupAddon align="block-end" className="justify-end">
            <Button
              type="submit"
              aria-label="Send"
              title="Send"
              size={hasGlass() ? "icon-sm" : "default"}
              disabled={sending || !payload || payload.length > 1600}
            >
              {hasGlass() ? <ArrowUpIcon aria-hidden="true" /> : "Send"}
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </section>
  );
}
