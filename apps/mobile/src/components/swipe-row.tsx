import type { PropsWithChildren } from "react";
import type { RowAction } from "./row-action-button";

export type SwipeRowProps = PropsWithChildren<{
  /** Swiping right moves it forward, such as Done. */
  right?: RowAction | undefined;
  /** Swiping left puts it off or away, such as Tomorrow. */
  left?: RowAction | undefined;
}>;

/** One action on each side of a row, on iPhone only. Elsewhere the row's menu has the same ones. */
export function SwipeRow({ children }: SwipeRowProps) {
  return children;
}
