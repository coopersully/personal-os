import type { NoteBlock } from "@personal-os/domain";
import type { TextStyle } from "react-native";

/** The sizes of a page's lines, the same on iPhone, on the Mac and in a browser. */
export const textStyles = {
  heading1: { fontSize: 29, lineHeight: 35, fontWeight: "700", letterSpacing: -0.7 },
  heading2: { fontSize: 23, lineHeight: 29, fontWeight: "700", letterSpacing: -0.5 },
  heading3: { fontSize: 18, lineHeight: 25, fontWeight: "600", letterSpacing: -0.2 },
  body: { fontSize: 17, lineHeight: 27 },
  quote: { fontSize: 23, lineHeight: 32, fontWeight: "500", letterSpacing: -0.4 },
} satisfies Record<string, TextStyle>;
export const indentWidth = 28;

type Look = "heading1" | "heading2" | "heading3" | Exclude<NoteBlock["type"], "heading">;
export const lookOf = (block: NoteBlock): Look =>
  block.type === "heading" ? `heading${block.level}` : block.type;
export const styleOf = (block: NoteBlock): TextStyle =>
  textStyles[
    block.type === "heading" || block.type === "quote" ? (lookOf(block) as "quote") : "body"
  ];
/** The room above and below a line. A heading stands closer to its own words than to those before. */
export function space(look: Look): readonly [number, number] {
  if (look === "heading3") return [18, 2];
  if (look === "heading1" || look === "heading2") return [26, 4];
  if (look === "quote") return [14, 14];
  // Records in a row share their line, so they read as one list.
  if (look === "record" || look === "divider") return [0, 0];
  return look === "code" || look === "table" || look === "image" ? [8, 8] : [3, 3];
}
