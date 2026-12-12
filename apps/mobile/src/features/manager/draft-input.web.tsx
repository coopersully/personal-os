import { useTheme } from "../../theme";
import type { DraftInputProps } from "./draft-input";
export function DraftInput({ value, enabled, change, submit }: DraftInputProps) {
  const t = useTheme();
  return (
    <textarea
      aria-label="Reply to your agent"
      placeholder="Reply to your agent…"
      maxLength={1600}
      rows={1}
      disabled={!enabled}
      value={value}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          submit();
        }
      }}
      style={{
        flex: 1,
        minWidth: 0,
        boxSizing: "border-box",
        minHeight: 44,
        maxHeight: 128,
        resize: "none",
        border: 0,
        background: "transparent",
        color: t.ink,
        padding: "10px 8px",
        font: "inherit",
        lineHeight: "24px",
        outlineOffset: 1,
        fieldSizing: "content",
      }}
    />
  );
}
