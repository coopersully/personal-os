import { createContext, type ReactNode, useContext } from "react";
import { ApprovalHandIcon, ArrowUpIcon, ChevronDownIcon, XIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";

export const ComposerReviews = createContext<ReactNode>(null);

export function DecisionTab({
  children,
  expanded,
  disabled,
  onClick,
}: {
  children: ReactNode;
  expanded: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      className="chat-decision-toggle"
      size="sm"
      variant="ghost"
      aria-expanded={expanded}
      disabled={disabled}
      onClick={onClick}
    >
      <ApprovalHandIcon aria-hidden />
      <span className="truncate">{children}</span>
      <ChevronDownIcon aria-hidden className={expanded ? "rotate-180" : undefined} />
    </Button>
  );
}

export function ChatComposer({
  text,
  onChange,
  onSubmit,
  sending,
  disabled,
  blocked = false,
  hideReviews = false,
  maxLength = 1600,
  label = "Reply to your agent",
  placeholder = "Reply to your agent…",
  sendLabel = "Send message",
  attachment,
  children,
  descriptionId,
}: {
  text: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  sending: boolean;
  disabled: boolean;
  blocked?: boolean;
  hideReviews?: boolean;
  maxLength?: number;
  label?: string;
  placeholder?: string;
  sendLabel?: string;
  attachment?: { title: string; label: string; remove: () => void } | undefined;
  children?: ReactNode;
  descriptionId?: string | undefined;
}) {
  const reviews = useContext(ComposerReviews);
  return (
    <div className="chat-dock">
      {!hideReviews && (children ?? reviews)}
      <form
        data-sending={sending || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (!sending && !disabled && !blocked) onSubmit();
        }}
      >
        <InputGroup className="chat-composer">
          {attachment?.title.trim() && (
            <InputGroupAddon align="block-start">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="max-w-full rounded-full"
                disabled={sending}
                aria-label={attachment.label}
                onClick={attachment.remove}
              >
                <span className="truncate">{attachment.title}</span>
                <XIcon aria-hidden />
              </Button>
            </InputGroupAddon>
          )}
          <InputGroupTextarea
            aria-label={label}
            aria-describedby={descriptionId}
            placeholder={placeholder}
            maxLength={maxLength}
            value={text}
            disabled={sending || blocked}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <InputGroupAddon align="block-end">
            <Button
              size="icon-sm"
              type="submit"
              aria-label={sendLabel}
              title={sendLabel}
              disabled={sending || disabled || blocked}
            >
              <ArrowUpIcon aria-hidden />
            </Button>
          </InputGroupAddon>
        </InputGroup>
      </form>
    </div>
  );
}
