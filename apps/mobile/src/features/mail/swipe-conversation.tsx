import type { PropsWithChildren } from "react";
import type { RowAction } from "../../components/row-action-button";
import { SwipeRow } from "../../components/swipe-row";

/** A conversation's swipes, on the sides the person chose in Mail settings. */
export function SwipeConversation({
  actions,
  selecting,
  children,
  swipe,
}: PropsWithChildren<{
  actions: readonly RowAction[];
  selecting: boolean;
  swipe?: { left: string; right: string } | undefined;
}>) {
  const find = (configured: string) => {
    if (selecting) return undefined;
    // Reply later is the same local hold. Respect the person's configured swipe side.
    const id =
      configured === "snooze" && actions.some((action) => action.id === "replyLater")
        ? "replyLater"
        : configured;
    return actions.find((action) => action.id === id);
  };
  return (
    <SwipeRow left={find(swipe?.left ?? "archive")} right={find(swipe?.right ?? "unread")}>
      {children}
    </SwipeRow>
  );
}
