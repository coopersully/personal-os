import { ApiClientError } from "@personal-os/api-client";
import { nextAgentCheckLabel, type TextingAgentRun } from "@personal-os/domain";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { LockIcon } from "@/components/icons";
import { workspaceIds } from "@/components/workspace-identity";
import { ChatInfo } from "@/features/agent-chat/chat-info";
import { ChatRecord, hasChatContent } from "@/features/agent-chat/chat-message";
import { ChatComposer, ComposerReviews } from "@/features/agent-chat/composer";
import { useChatScroll } from "@/features/agent-chat/use-chat-scroll";
import { hasGlass } from "@/features/desktop/glass";
import { decisionTagPrefix, useMailDecisionTag } from "@/features/mail/decision-chat";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { api } from "../../api.js";
import { QueryFeedback } from "../../components/async-state.js";
import { DataViewLoading } from "../../components/data-view-state.js";
import { Button } from "../../components/ui/button.js";
import { ConversationPreview, conversationPreviewMode } from "./conversation-preview.js";
import { ConversationSetup, conversationSetupInstruction } from "./conversation-setup.js";
import {
  AgentWaitStatus,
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
  const { tag, clearTag } = useMailDecisionTag();
  const prefix = decisionTagPrefix(tag);
  const [draft, setDraft] = useState("");
  const [messageId, setMessageId] = useState(() => crypto.randomUUID());
  const payload = prefix + draft.trim();
  const validDraft = Boolean(draft.trim()) && payload.length <= 1600;
  const previousPrefix = useRef(prefix);
  useEffect(() => {
    if (previousPrefix.current !== prefix) {
      previousPrefix.current = prefix;
      setMessageId(crypto.randomUUID());
    }
  }, [prefix]);
  const send = useFeedbackMutation({
    feedback: { action: "send your message", safeToRetry: true },
    mutationFn: () => api.postConversationMessage({ id: messageId, text: payload }),
    onSuccess: () => {
      clearTag();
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
  const status = denied(agent.error) ? undefined : agent.data?.pages[0];
  const chatReady = status?.chatReady === true;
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
  const privateDenied = denied(history.error) || denied(agent.error);
  const historyMessages =
    chatReady && !privateDenied
      ? [
          ...new Map(
            [...(history.data?.pages ?? [])]
              .reverse()
              .flatMap((page) => page.messages)
              .filter(hasChatContent)
              .map((message) => [message.id, message]),
          ).values(),
        ].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id))
      : [];
  // The desktop decision dock replaces generic SMS reminders. Keep
  // specific notifications, reply anchors and the original Messages log.
  const dock = useContext(ComposerReviews);
  const referenced = new Set(historyMessages.flatMap((message) => message.replyToMessageIds ?? []));
  const messages =
    embedded && dock
      ? historyMessages.filter(
          (message) =>
            message.senderKind !== "system" ||
            message.id === target ||
            !/^nohmi: Review needed: Finance item\. Review: https?:\/\/[^/\s]+\/finances\?review=open$/u.test(
              message.text.trim(),
            ) ||
            referenced.has(message.id),
        )
      : historyMessages;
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
  const connection = history.data?.pages[0]?.connection;
  const locked = embedded && (privateDenied || (Boolean(status) && !chatReady));
  const thinking = runs.some((run) => run.state === "running");
  const managedScroll = embedded || hasGlass();
  const scroll = useChatScroll<HTMLElement>(
    messages[0]?.id,
    messages.at(-1)?.id,
    thinking || send.isPending,
    target,
  );
  const lockReason = privateDenied
    ? "This account needs access to Messages before you can read or reply."
    : conversationSetupInstruction(status?.readiness);
  return (
    <>
      <ChatInfo>
        {!locked &&
          !privateDenied &&
          chatReady &&
          connection?.state === "active" &&
          connection.senderPhoneNumber && (
            <p data-user-content>
              Text {connection.senderPhoneNumber} from {connection.maskedPhoneNumber}.
            </p>
          )}
      </ChatInfo>
      {locked && (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto py-3">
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
      <section
        ref={managedScroll ? scroll : undefined}
        hidden={locked}
        className={`mx-auto flex w-full max-w-3xl flex-col gap-4 py-2 ${managedScroll ? "chat-scroll min-h-0 min-w-0 flex-1" : ""}`}
        aria-label="Messages"
      >
        {!embedded && <ConversationNavigation workspace={workspace} />}
        <QueryFeedback query={agent} title="Couldn’t load agent status." />
        {privateDenied ? null : !status ? (
          agent.isPending && <DataViewLoading label="Checking your agent connection" />
        ) : !chatReady ? (
          embedded ? null : (
            <ConversationSetup status={status} />
          )
        ) : (
          <>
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
            {thinking && <AgentWaitStatus active label="Agent is thinking…" />}
            {Boolean(status.pendingCount) && (
              <AgentWaitStatus
                label={
                  status.pendingCount +
                  (status.pendingCount === 1 ? " message waiting" : " messages waiting") +
                  " for your agent."
                }
                nextCheck={thinking ? null : nextAgentCheckLabel(status.nextCheckAt, timeZone)}
              />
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
                          item.note.trim() &&
                          item.state !== "completed" &&
                          (!workspace || item.domain === workspace),
                      ) && (
                        <ul aria-label="Pending work" className="flex flex-col gap-2">
                          {run.work
                            .filter(
                              (item) =>
                                item.note.trim() &&
                                item.state !== "completed" &&
                                (!workspace || item.domain === workspace),
                            )
                            .map((item) => (
                              <li key={`${item.domain}:${item.key}`}>
                                <ChatRecord
                                  {...(item.domain === "knowledge"
                                    ? {}
                                    : { workspace: item.domain })}
                                >
                                  <span className="font-medium capitalize">{item.domain}</span>:{" "}
                                  {item.note} ({item.state}, reported by your agent)
                                </ChatRecord>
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
        <ChatComposer
          text={locked ? "" : draft}
          onSubmit={() => send.mutate()}
          onChange={(value) => {
            setDraft(value);
            setMessageId(crypto.randomUUID());
          }}
          sending={send.isPending}
          disabled={!validDraft}
          blocked={!chatReady || privateDenied}
          hideReviews={privateDenied}
          maxLength={1600 - prefix.length}
          placeholder={
            chatReady && !privateDenied ? "Reply to your agent…" : "Connect your agent to reply"
          }
          attachment={
            !locked && tag
              ? { title: tag.title, label: `Unlink ${tag.title}`, remove: clearTag }
              : undefined
          }
        />
      )}
    </>
  );
}
