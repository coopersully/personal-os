import { useTheme } from "../../theme";
import type { DraftInputProps } from "./draft-input";
export function DraftInput({
  value,
  enabled,
  maxLength,
  label,
  hint,
  change,
  submit,
}: DraftInputProps) {
  const t = useTheme();
  return (
    <textarea
      aria-label={label}
      placeholder={hint}
      maxLength={maxLength}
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
        padding: "11px 8px",
        fontFamily: "inherit",
        // Under 16 px iOS zooms the page in when the field is tapped.
        fontSize: 16,
        lineHeight: "22px",
        outlineOffset: 1,
        fieldSizing: "content",
      }}
    />
  );
}
