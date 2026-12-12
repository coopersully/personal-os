import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function MessageBubble({
  human,
  system = false,
  children,
}: {
  human: boolean;
  system?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-slot="message-bubble"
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
      {children}
    </div>
  );
}
