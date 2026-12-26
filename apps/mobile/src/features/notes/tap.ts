import type { GestureResponderEvent, TextLayoutEvent } from "react-native";

type Lines = TextLayoutEvent["nativeEvent"]["lines"];

/** The character nearest a tap, counted in the words as they are drawn. */
export function tappedCharacter(event: GestureResponderEvent, lines: Lines | null): number | null {
  if (!lines?.length) return null;
  const { locationX: x, locationY: y } = event.nativeEvent;
  let before = 0;
  for (const [index, line] of lines.entries()) {
    if (y > line.y + line.height && index < lines.length - 1) {
      before += line.text.length;
      continue;
    }
    // iOS says how wide the line is, not each letter; near enough to land in the right word.
    const share = line.width ? Math.max(0, Math.min(1, (x - line.x) / line.width)) : 1;
    return before + Math.round(share * line.text.trimEnd().length);
  }
  return before;
}
