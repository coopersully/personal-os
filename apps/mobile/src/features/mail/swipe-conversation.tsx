import type { PropsWithChildren } from "react";
import type { RowAction } from "../../components/row-action-button";
export type SwipeConversationProps = PropsWithChildren<{
  actions: readonly RowAction[];
  selecting: boolean;
}>;
export function SwipeConversation({ children }: SwipeConversationProps) {
  return children;
}
