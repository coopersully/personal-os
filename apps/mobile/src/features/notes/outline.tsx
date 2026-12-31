import type { RefObject } from "react";
import type { ViewInstance } from "react-native";
import type { Heading } from "./headings";

export type OutlineProps = {
  headings: readonly Heading[];
  root: RefObject<ViewInstance | null>;
  /** How wide the page is. The outline only stands in room the page leaves free. */
  width: number;
};
/** An iPhone has no room beside the page. Its headings are in the page's menu. */
export const Outline = (_props: OutlineProps) => null;
export const hasRoom = (_width: number) => false;

export type GoToHeading = {
  id: string;
  root: OutlineProps["root"];
  tops: ReadonlyMap<string, number>;
  scroll: ((y: number) => void) | null;
};
export function goToHeading({ id, tops, scroll }: GoToHeading) {
  const top = tops.get(id);
  if (top !== undefined) scroll?.(top);
}
