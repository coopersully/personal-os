import { ApiClientError } from "@personal-os/api-client";
import type { TextingAgentRun } from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowUpIcon, LockIcon } from "@/components/icons";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { workspaceIds } from "@/components/workspace-identity";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { api } from "../../api.js";
import { QueryFeedback } from "../../components/async-state.js";
import { DataViewLoading } from "../../components/data-view-state.js";
import { Button } from "../../components/ui/button.js";
import { ConversationPreview, conversationPreviewMode } from "./conversation-preview.js";
import { ConversationSetup } from "./conversation-setup.js";
import {
  ConversationNavigation,
  ConversationView,
  type ConversationWorkspace,
} from "./conversation-view.js";
import { TextingRunRecovery } from "./run-recovery.js";

export const textingRunLabels = {
  submitting: "Starting your agent",
  started: "Agent session started",
  running: "Your agent is working",
  completed: "Reply recorded",
  uncertain: "Agent start could not be confirmed",
  blocked: "Agent needs attention",
} as const;

function runLabel(run: TextingAgentRun) {
  if (run.reason === "retry_requested") return "Saved request queued again";
  if (run.reason === "human_closed") return "Closed without retrying";
  if (run.reason === "shutdown_deferred") return "Waiting for nohmi to resume";
  if (run.reason === "rate_limited") return "Waiting for the usage limit to reset";
  return textingRunLabels[run.state];
}
const denied = (error: unknown) =>
  error instanceof ApiClientError && [401, 403].includes(error.status);
const polling = () => (document.hidden ? false : 10_000);

type HistoryCursor = { aroundCursor?: string; beforeCursor?: string; afterCursor?: string };

type Props = { userId: string; timeZone: string; workspace?: ConversationWorkspace | undefined };
export function TextConversation(props: Props) {
  const location = useLocation();
  const preview = conversationPreviewMode(
    new URL(`${location.pathname}${location.search}`, window.location.origin),
  );
  const selected = new URLSearchParams(location.search).get("workspace");
  const workspace = workspaceIds.find((id) => id === selected);
  return preview ? (
    <ConversationPreview mode={preview} workspace={workspace} timeZone={props.timeZone} />
  ) : (
    <LiveConversation key={props.userId} {...props} workspace={undefined} />
  );
}

export function LiveConversation({
  userId,
  timeZone,
  workspace,
  embedded = false,
}: Props & { embedded?: boolean }) {
  const [draft, setDraft] = useState("");
  const [messageId, setMessageId] = useState(() => crypto.randomUUID());
  const send = useFeedbackMutation({
    feedback: { action: "send your message", safeToRetry: true },
    mutationFn: () => api.postConversationMessage({ id: messageId, text: draft.trim() }),
    onSuccess: () => {
      setDraft("");
      setMessageId(crypto.randomUUID());
      void client.invalidateQueries({ queryKey: ["text-conversation", userId] });
      void client.invalidateQueries({ queryKey: ["texting-agent", userId] });
    },
  });
  const mount = useId();
  const { hash } = useLocation();
  const target = hash.startsWith("#message-") ? hash.slice("#message-".length) : undefined;
  const scrolledTarget = useRef<string | undefined>(undefined);
  const client = useQueryClient();
  const agentQueryKey = ["texting-agent", userId, mount];
  const agent = useInfiniteQuery({
    queryKey: agentQueryKey,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.getTextingAgentStatus(pageParam ? { beforeRun: pageParam } : {}),
    getNextPageParam: (page) => page.nextRunCursor ?? undefined,
    refetchInterval: polling,
  });
  const connectionQuery = useQuery({
    queryKey: ["texting-connection", userId, mount],
    queryFn: () => api.getTextingConnection(),
    refetchInterval: polling,
  });
  const status = denied(agent.error) ? undefined : agent.data?.pages[0];
  const chatReady = status?.chatReady === true && !denied(connectionQuery.error);
  const history = useInfiniteQuery({
    queryKey: ["text-conversation", userId, mount, timeZone, workspace ?? "all", target],
    enabled: chatReady,
    initialPageParam: (target ? { aroundCursor: target } : {}) as HistoryCursor,
    queryFn: ({ pageParam }) =>
      api.getTextConversation(timeZone, {
        limit: 50,
        ...(workspace ? { workspace } : {}),
        ...pageParam,
      }),
    getNextPageParam: (page): HistoryCursor | undefined =>
      page.hasEarlierMessages && page.earlierCursor
        ? { beforeCursor: page.earlierCursor }
        : undefined,
    getPreviousPageParam: (page): HistoryCursor | undefined =>
      page.newerCursor ? { afterCursor: page.newerCursor } : undefined,
    refetchInterval: polling,
  });
  const privateDenied =
    denied(history.error) || denied(agent.error) || denied(connectionQuery.error);
  const messages =
    chatReady && !privateDenied
      ? [
          ...new Map(
            [...(history.data?.pages ?? [])]
              .reverse()
              .flatMap((page) => page.messages)
              .map((message) => [message.id, message]),
          ).values(),
        ].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
      : [];
  useEffect(() => {
    if (!target) {
      scrolledTarget.current = undefined;
      return;
    }
    if (scrolledTarget.current === target || !messages.some((message) => message.id === target))
      return;
    const element = document.getElementById(`message-${target}`);
    if (element) {
      element.scrollIntoView({ block: "center" });
      element.focus({ preventScroll: true });
      scrolledTarget.current = target;
    }
  }, [messages, target]);
  const runs = privateDenied
    ? []
    : [
        ...new Map(
          [...(agent.data?.pages ?? [])]
            .reverse()
            .flatMap((page) => page.runs)
            .map((run) => [run.id, run]),
        ).values(),
      ].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const connection = privateDenied ? undefined : connectionQuery.data;
  const locked = embedded && (privateDenied || (Boolean(status) && !chatReady));
  const thinking = runs.some((run) => run.state === "running");
  const lockReason = privateDenied
    ? "This account needs access to Messages before you can read or reply."
    : connection?.state !== "active"
      ? "Verify your phone in Texting settings to connect this conversation."
      : status?.readiness !== "ready"
        ? "Connect your agent in Texting settings to start receiving replies."
        : `Text “Hello nohmi” to ${connection.senderPhoneNumber ?? "your nohmi number"}. Chat opens when the first reply is delivered.`;
  return (
    <>
      <section
        inert={locked}
        className={`mx-auto flex w-full max-w-3xl flex-col gap-4 py-2 ${embedded ? "chat-scroll min-h-0 min-w-0 flex-1" : ""}`}
        aria-label="Messages"
      >
        {!embedded && <ConversationNavigation workspace={workspace} />}
        <QueryFeedback query={agent} title="Couldn’t load agent status." />
        <QueryFeedback query={connectionQuery} title="Couldn’t load Texting setup." />
        {privateDenied ? null : !status ? (
          agent.isPending && <DataViewLoading label="Checking your agent connection" />
        ) : !chatReady ? (
          embedded ? null : (
            <ConversationSetup status={status} connection={connection} />
          )
        ) : (
          <>
            {connection?.senderPhoneNumber && (
              <p className="text-center text-xs text-muted-foreground">
                Text {connection.senderPhoneNumber} from {connection.maskedPhoneNumber}.
              </p>
            )}
            <QueryFeedback query={history} title="Couldn’t load your messages." />
            {history.isPending ? (
              <DataViewLoading label="Loading your conversation" />
            ) : (
              <>
                {history.hasNextPage && (
                  <Button
                    variant="ghost"
                    disabled={history.isFetchingNextPage}
                    onClick={() => void history.fetchNextPage()}
                  >
                    Load older messages
                  </Button>
                )}
                <ConversationView messages={messages} workspace={workspace} timeZone={timeZone} />
                {history.hasPreviousPage && (
                  <Button
                    variant="ghost"
                    disabled={history.isFetchingPreviousPage}
                    onClick={() => void history.fetchPreviousPage()}
                  >
                    Load newer messages
                  </Button>
                )}
              </>
            )}
            {thinking && (
              <p
                role="status"
                className="flex items-center gap-2 self-start rounded-2xl bg-muted px-3 py-2 text-xs text-muted-foreground"
              >
                <span aria-hidden="true" className="motion-safe:animate-pulse">
                  •••
                </span>
                Agent is thinking…
              </p>
            )}
            {Boolean(status.pendingCount) && (
              <p className="text-center text-xs text-muted-foreground">
                {status.pendingCount}{" "}
                {status.pendingCount === 1 ? "message waiting" : "messages waiting"} for your agent.
              </p>
            )}
          </>
        )}
        {!privateDenied && runs.length > 0 && (
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer py-2">Agent runs</summary>
            <ol className="mt-2 flex flex-col gap-4" aria-label="Agent runs">
              {runs.map((run) => (
                <li key={run.id} className="border-b border-border/40 pb-4 last:border-0">
                  <article
                    aria-label={`Run from ${new Date(run.createdAt).toLocaleString(undefined, { timeZone })}`}
                    className="flex flex-col gap-2"
                  >
                    <p>
                      <time dateTime={run.createdAt}>
                        {new Date(run.createdAt).toLocaleString(undefined, { timeZone })}
                      </time>
                      {" · "}
                      {runLabel(run)}
                    </p>
                    <TextingRunRecovery
                      run={run}
                      onRecovered={() => {
                        void client.invalidateQueries({ queryKey: agentQueryKey });
                      }}
                    />
                    {chatReady &&
                      run.work.some(
                        (item) =>
                          item.state !== "completed" && (!workspace || item.domain === workspace),
                      ) && (
                        <ul aria-label="Pending work" className="flex flex-col gap-2">
                          {run.work
                            .filter(
                              (item) =>
                                item.state !== "completed" &&
                                (!workspace || item.domain === workspace),
                            )
                            .map((item) => (
                              <li key={`${item.domain}:${item.key}`}>
                                <span className="font-medium capitalize">{item.domain}</span>:{" "}
                                {item.note} ({item.state}, reported by your agent)
                              </li>
                            ))}
                        </ul>
                      )}
                  </article>
                </li>
              ))}
            </ol>
            {agent.hasNextPage && (
              <Button
                variant="ghost"
                disabled={agent.isFetchingNextPage}
                onClick={() => void agent.fetchNextPage()}
              >
                Load older runs
              </Button>
            )}
          </details>
        )}
      </section>
      {(embedded || !workspace) && (
        <form
          inert={locked}
          className="shrink-0 pb-3 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (chatReady && !privateDenied && draft.trim() && !send.isPending) send.mutate();
          }}
        >
          <InputGroup className="chat-composer">
            <InputGroupTextarea
              className="min-h-12 max-h-36 overflow-y-auto"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              aria-label="Reply to your agent"
              placeholder={chatReady ? "Reply to your agent…" : "Connect your agent to reply"}
              maxLength={1600}
              disabled={!chatReady || privateDenied || send.isPending}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setMessageId(crypto.randomUUID());
              }}
            />
            <InputGroupAddon align="block-end" className="justify-end">
              <Button
                size="icon-sm"
                aria-label="Send message"
                title="Send message"
                type="submit"
                disabled={!chatReady || privateDenied || !draft.trim() || send.isPending}
              >
                <ArrowUpIcon />
              </Button>
            </InputGroupAddon>
          </InputGroup>
        </form>
      )}
      {locked && (
        <div className="absolute inset-0 z-10 flex items-center justify-center overflow-y-auto bg-muted/50 p-3 chat-lock-backdrop">
          <section
            aria-label="Messages locked"
            className="my-auto w-full max-w-sm rounded-xl border border-foreground/25 bg-background p-4"
          >
            <LockIcon aria-hidden="true" className="mb-3 size-5 text-muted-foreground" />
            <h3 className="font-semibold">Messages locked</h3>
            <p className="mb-4 mt-1 text-sm text-muted-foreground">{lockReason}</p>
            <Button asChild size="sm">
              <Link to="/settings?page=texting">Open Texting settings</Link>
            </Button>
          </section>
        </div>
      )}
    </>
  );
}
