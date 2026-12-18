import type { MailThread } from "@personal-os/domain";
import { StarIcon } from "@/components/icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { formatRelativeTime } from "@/lib/time-format";
import type { MailListDensity } from "./mail";

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

export function ThreadRow({
  active,
  density,
  select,
  thread,
}: {
  active: boolean;
  density: MailListDensity;
  select: (row: HTMLButtonElement) => void;
  thread: Pick<
    MailThread,
    "from" | "subject" | "unread" | "receivedAt" | "snippet" | "starred" | "messageCount"
  >;
}) {
  return (
    <button
      aria-label={`${thread.from.name || thread.from.address || "Unknown sender"}: ${thread.subject}`}
      aria-current={active ? "true" : undefined}
      className={`mail-thread-row${active ? " is-active" : ""}${thread.unread ? " is-unread" : ""}`}
      data-density={density}
      onClick={(event) => select(event.currentTarget)}
      type="button"
    >
      <span className="mail-thread-row__sender">
        <Avatar className="mail-thread-row__avatar" size="sm">
          <AvatarFallback>
            {initials(thread.from.name || thread.from.address || "?")}
          </AvatarFallback>
        </Avatar>
        <span>{thread.from.name || thread.from.address || "Unknown sender"}</span>
      </span>
      <time>{formatRelativeTime(thread.receivedAt)}</time>
      <span className="mail-thread-row__summary">
        <strong>{thread.subject}</strong>
        <span className="mail-thread-row__snippet">{thread.snippet || "No preview available"}</span>
      </span>
      <span className="mail-thread-row__meta">
        {thread.starred ? (
          <StarIcon aria-label="Starred" className="size-[13px]" weight="Filled" />
        ) : null}
        {thread.messageCount > 1 ? `${thread.messageCount} messages` : null}
      </span>
    </button>
  );
}
