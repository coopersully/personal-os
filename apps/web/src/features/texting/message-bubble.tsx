import { ChatBubble } from "@personal-os/client-features/navigation";
import type { ReactNode } from "react";

export function MessageBubble({
  human,
  system = false,
  children,
}: {
  human: boolean;
  system?: boolean;
  children: ReactNode;
}) {
  if (system)
    return (
      <div
        data-slot="message-bubble"
        className="max-w-full whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground"
      >
        {children}
      </div>
    );
  return (
    <ChatBubble
      mine={human}
      ink="var(--foreground)"
      canvas="var(--background)"
      subtle="color-mix(in srgb, var(--foreground) 9%, var(--background))"
      render={({ paddingHorizontal, paddingVertical, ...style }, color) => (
        <div
          data-slot="message-bubble"
          data-mine={human}
          className="chat-bubble min-w-0 max-w-[90%] text-sm normal-case"
          style={{
            ...style,
            color,
            paddingInline: paddingHorizontal,
            paddingBlock: paddingVertical,
          }}
        >
          {children}
        </div>
      )}
    />
  );
}
