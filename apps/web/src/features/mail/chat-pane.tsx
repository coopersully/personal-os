import { useInfiniteQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { hasChatContent } from "@/features/agent-chat/chat-message";
import { ChatComposer } from "@/features/agent-chat/composer";
import { useChatScroll } from "@/features/agent-chat/use-chat-scroll";
import { ConversationView } from "@/features/texting/conversation-view";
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
    .flatMap((page) => page.messages)
    .filter(hasChatContent);
  const scroll = useChatScroll<HTMLDivElement>(messages[0]?.id, messages.at(-1)?.id, sending);
  return (
    <section aria-label="Mail chat" className="flex min-h-0 flex-1 flex-col gap-3">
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
        <ConversationView messages={messages} timeZone={timeZone} />
        {!!pages[0]?.queued && (
          <p role="status" className="text-sm text-muted-foreground">
            {pages[0].upkeepConnected
              ? "Queued for your Mail agent’s next check, or sooner if it’s available."
              : "Message saved. Add an agent to get replies."}
          </p>
        )}
      </div>
      <ChatComposer
        text={draft}
        label="Message Mail"
        sendLabel="Send"
        onChange={setDraft}
        onSubmit={() => void send()}
        sending={sending}
        disabled={!payload || payload.length > 1600}
        attachment={
          tag ? { title: tag.title, label: `Remove ${tag.title}`, remove: clearTag } : undefined
        }
      />
    </section>
  );
}
