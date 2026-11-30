import { splitDecisionReply, type TextMessage } from "@personal-os/domain";
import { Fragment } from "react";
import { Link } from "react-router-dom";
import { DataViewEmpty } from "@/components/data-view-state";
import { ChevronDownIcon, ReplyIcon, SettingsIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkspaceHeaderControls } from "@/components/workspace-header-controls";
import {
  WorkspaceIcon,
  type WorkspaceId,
  workspaceIdentities,
  workspaceIds,
} from "@/components/workspace-identity";
import { cn } from "@/lib/utils";
import { MessageMarkdown } from "./message-markdown";

export type ConversationWorkspace = WorkspaceId;

export function conversationUrl(workspace?: WorkspaceId, preview?: string) {
  const params = new URLSearchParams();
  if (workspace && preview) params.set("workspace", workspace);
  if (preview) params.set("preview", preview);
  return `/messages${params.size ? `?${params}` : ""}`;
}

export function ConversationNavigation({
  workspace,
  preview,
}: {
  workspace?: WorkspaceId | undefined;
  preview?: string | undefined;
}) {
  const suffix = preview ? `?preview=${preview}` : "";
  return (
    <WorkspaceHeaderControls label="Message views">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" aria-label="Message views">
            {workspace ? workspaceIdentities[workspace].label : "All messages"}
            <ChevronDownIcon data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild data-active={!workspace}>
            <Link to={`/messages${suffix}`} aria-current={!workspace ? "page" : undefined}>
              <ReplyIcon />
              All messages
            </Link>
          </DropdownMenuItem>
          {preview &&
            workspaceIds.map((id) => (
              <DropdownMenuItem key={id} asChild data-active={workspace === id}>
                <Link
                  to={conversationUrl(id, preview)}
                  aria-current={workspace === id ? "page" : undefined}
                >
                  <WorkspaceIcon size="sm" workspace={id} />
                  {workspaceIdentities[id].label}
                </Link>
              </DropdownMenuItem>
            ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/settings?page=texting">
              <SettingsIcon />
              Texting settings
            </Link>
          </DropdownMenuItem>
          {preview && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link to={conversationUrl(workspace, "messages-locked")}>Preview setup</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to={conversationUrl(workspace)}>Exit preview</Link>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </WorkspaceHeaderControls>
  );
}

export function ConversationView({
  messages,
  workspace,
  timeZone,
  preview,
}: {
  messages: TextMessage[];
  workspace?: WorkspaceId | undefined;
  timeZone: string;
  preview?: string | undefined;
}) {
  const date = (value: string) =>
    new Intl.DateTimeFormat(undefined, {
      timeZone,
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(value));
  const time = (value: string) =>
    new Intl.DateTimeFormat(undefined, { timeZone, hour: "numeric", minute: "2-digit" }).format(
      new Date(value),
    );
  const byId = new Map(messages.map((message) => [message.id, message]));
  if (!messages.length)
    return (
      <DataViewEmpty
        icon={ReplyIcon}
        title={
          workspace
            ? `No ${workspaceIdentities[workspace].label} messages yet`
            : "Your conversation starts here"
        }
        description={
          workspace
            ? "Messages appear here when your agent connects them to this workspace."
            : "Text nohmi from your verified phone. Your messages and replies appear here."
        }
      >
        {workspace && (
          <Button variant="outline" asChild>
            <Link to={`/messages${preview ? `?preview=${preview}` : ""}`}>View all messages</Link>
          </Button>
        )}
      </DataViewEmpty>
    );
  return (
    <ol
      className="chat-history flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]"
      aria-label="Conversation history"
    >
      {messages.map((message, index) => {
        const human = message.senderKind === "human" || message.direction === "inbound";
        const system = message.senderKind === "system";
        const parent = message.replyToMessageIds?.map((id) => byId.get(id)).find(Boolean);
        const { reference, body } =
          human && !system
            ? splitDecisionReply(message.text)
            : { reference: null, body: message.text };
        const previous = messages[index - 1];
        const firstOfDay = !previous || date(previous.occurredAt) !== date(message.occurredAt);
        return (
          <Fragment key={message.id}>
            {firstOfDay && (
              <li className="py-1 text-center text-xs text-muted-foreground">
                <time dateTime={message.occurredAt}>{date(message.occurredAt)}</time>
              </li>
            )}
            <li
              id={`message-${message.id}`}
              tabIndex={-1}
              aria-label={system ? "System event" : undefined}
              className={cn(
                "flex min-w-0 flex-col gap-1 scroll-mt-24",
                system ? "items-center py-2 text-center" : human ? "items-end" : "items-start",
              )}
            >
              {!system && (
                <div
                  className={
                    parent
                      ? "flex max-w-[92%] items-center gap-2 px-1 text-xs text-muted-foreground"
                      : "sr-only"
                  }
                >
                  <span className="sr-only">{human ? "You" : "Your agent"}</span>
                  {parent && (
                    <a
                      className="flex min-w-0 items-center gap-1 hover:text-foreground"
                      href={`#message-${parent.id}`}
                      aria-label={
                        parent.id === previous?.id
                          ? "Reply to previous message"
                          : `Reply to: ${parent.text}`
                      }
                    >
                      <ReplyIcon className="size-3 shrink-0" aria-hidden="true" />
                      {parent.id !== previous?.id && <span className="min-w-0">{parent.text}</span>}
                    </a>
                  )}
                </div>
              )}
              {reference && (
                <div className="flex max-w-[92%] items-center gap-1 px-1 text-xs text-muted-foreground">
                  <ReplyIcon aria-hidden="true" className="size-3 shrink-0" />
                  <span>{reference}</span>
                </div>
              )}
              <div
                className={cn(
                  system
                    ? "max-w-full whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground"
                    : "min-w-0 max-w-[92%] rounded-2xl px-3 py-2 text-sm leading-relaxed text-foreground normal-case",
                  human
                    ? "whitespace-pre-wrap rounded-br-sm bg-muted"
                    : system
                      ? ""
                      : "rounded-bl-sm bg-secondary/65",
                )}
              >
                {human || system ? (
                  <p>{body || "Message without text"}</p>
                ) : (
                  <MessageMarkdown text={message.text || "Message without text"} />
                )}
              </div>
              <div
                className={cn(
                  "flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground",
                  human && "justify-end",
                )}
              >
                <time dateTime={message.occurredAt}>{time(message.occurredAt)}</time>
                {!human && !system && (
                  <span className={message.status === "delivered" ? "sr-only" : undefined}>
                    {message.status === "unknown"
                      ? "Delivery unconfirmed"
                      : message.status === "delivered"
                        ? "Delivered"
                        : message.status}
                  </span>
                )}
                {!system &&
                  message.workspaces?.map((id) => (
                    <Link
                      key={id}
                      className="rounded-sm px-1 hover:bg-selection hover:text-foreground"
                      to={conversationUrl(id, preview)}
                    >
                      {workspaceIdentities[id].label}
                    </Link>
                  ))}
                {workspace && (message.workspaces?.length ?? 0) > 1 && (
                  <Link
                    className="rounded-sm px-1 underline underline-offset-2 hover:text-foreground"
                    to={`/messages${preview ? `?preview=${preview}` : ""}#message-${message.id}`}
                  >
                    Full conversation
                  </Link>
                )}
              </div>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

export function AgentWaitStatus({
  label,
  nextCheck,
}: {
  label: string;
  nextCheck?: string | null;
}) {
  return (
    <div
      role="status"
      className="flex w-full flex-col items-center gap-1 py-2 text-center text-xs text-muted-foreground"
    >
      <span className="inline-flex items-center gap-2">
        <span aria-hidden="true" data-agent-pulse="" className="size-1.5 rounded-full bg-current" />
        {label}
      </span>
      {nextCheck && <span>{nextCheck}</span>}
    </div>
  );
}
