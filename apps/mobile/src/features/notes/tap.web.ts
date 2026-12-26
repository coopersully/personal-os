import type { GestureResponderEvent } from "react-native";

/** The character nearest a click, counted in the words as they are drawn. */
export function tappedCharacter(event: GestureResponderEvent, _lines: unknown): number | null {
  const { clientX, clientY } = event.nativeEvent as unknown as MouseEvent;
  const at = document.caretRangeFromPoint?.(clientX, clientY);
  const words = at?.startContainer.parentElement?.closest("[data-words]");
  if (!at || !words) return null;
  const before = document.createRange();
  before.selectNodeContents(words);
  before.setEnd(at.startContainer, at.startOffset);
  return before.toString().length;
}
