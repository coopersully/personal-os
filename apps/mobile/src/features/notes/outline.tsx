import type { NoteBlock } from "@personal-os/domain";
import type { RefObject } from "react";
import type { ViewInstance } from "react-native";

export type OutlineProps = {
  blocks: readonly NoteBlock[];
  root: RefObject<ViewInstance | null>;
  /** How wide the page is. The outline only stands in room the page leaves free. */
  width: number;
};
/** An iPhone has no room beside the page. */
export const Outline = (_props: OutlineProps) => null;
