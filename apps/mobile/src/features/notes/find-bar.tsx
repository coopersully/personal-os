import { useEffect, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { DropdownSurface } from "../../components/dropdown";
import { Icon, type IconName } from "../../components/icons";
import { tabular, useTheme, withAlpha } from "../../theme";
import { findRanges } from "./find";

/** The part of the page find looks through. */
export const findRoot = "note-page";
export const findLabel = "Find on this page";
const all = "nohmi-find";
const now = "nohmi-find-now";

type Marks = { set: (name: string, mark: unknown) => void; delete: (name: string) => void };
const marks = () => (globalThis.CSS as unknown as { highlights?: Marks } | undefined)?.highlights;
type HighlightMaker = new (...ranges: Range[]) => unknown;
let styled = false;
/** The browser paints found words itself, so the page's own text is never touched. */
function paint(ranges: readonly Range[], at: number) {
  const Highlight = (globalThis as { Highlight?: HighlightMaker }).Highlight;
  const painted = marks();
  if (!Highlight || !painted) return;
  if (!styled) {
    styled = true;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      `::highlight(${all}){background-color:rgba(240,170,60,.38)}::highlight(${now}){background-color:#f0a020;color:#1b1206}`,
    );
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  const current = ranges[at];
  painted.set(all, new Highlight(...ranges.filter((range) => range !== current)));
  if (current) painted.set(now, new Highlight(current));
  else painted.delete(now);
}
const clear = () => {
  marks()?.delete(all);
  marks()?.delete(now);
};

/** ⌘F: finds words on the page. The Mac app has no find of its own. */
export function FindBar({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const [words, setWords] = useState("");
  const [found, setFound] = useState<{ count: number; at: number }>({ count: 0, at: 0 });
  const ranges = useRef<Range[]>([]);
  const show = (at: number) => {
    const range = ranges.current[at];
    paint(ranges.current, at);
    setFound({ count: ranges.current.length, at });
    range?.startContainer.parentElement?.scrollIntoView({ block: "center" });
  };
  const read = (next: string) => {
    const root = document.getElementById(findRoot);
    ranges.current = root ? findRanges(root, next) : [];
    return ranges.current.length;
  };
  const look = (next: string) => {
    setWords(next);
    read(next);
    show(0);
  };
  const step = (by: number) => {
    // The page may have changed since the words were typed.
    const count = read(words);
    const at = Math.min(found.at, count - 1);
    if (!count) show(0);
    else show((at + by + count) % count);
  };
  useEffect(() => clear, []);
  const button = (label: string, icon: IconName, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 34,
        height: 34,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.3 : pressed ? 0.5 : 1,
      })}
    >
      <Icon name={icon} size={16} color={t.ink} />
    </Pressable>
  );
  return (
    <View style={{ position: "absolute", top: 64, right: 20, zIndex: 20 }}>
      <DropdownSurface
        style={{ flexDirection: "row", alignItems: "center", paddingLeft: 14, paddingRight: 6 }}
      >
        <View style={{ flexDirection: "row" }}>
          <TextInput
            autoFocus
            accessibilityLabel={findLabel}
            placeholder={findLabel}
            placeholderTextColor={withAlpha(t.ink, 0.4)}
            value={words}
            onChangeText={look}
            onKeyPress={(event) => {
              const { key, shiftKey } = event.nativeEvent as unknown as KeyboardEvent;
              if (key === "Enter") step(shiftKey ? -1 : 1);
              else if (key === "Escape") onClose();
              else return;
              event.preventDefault();
            }}
            style={
              {
                width: 190,
                color: t.ink,
                fontSize: 15,
                paddingVertical: 12,
                outlineWidth: 0,
              } as object
            }
          />
        </View>
        <Text
          accessibilityLiveRegion="polite"
          style={{ minWidth: 56, color: t.secondary, fontSize: 13, textAlign: "right", ...tabular }}
        >
          {words.trim() ? (found.count ? `${found.at + 1} of ${found.count}` : "None") : ""}
        </Text>
        {button("Previous", "arrowUp", () => step(-1), !found.count)}
        {button("Next", "arrowDown", () => step(1), !found.count)}
        {button("Close find", "cancel", onClose)}
      </DropdownSurface>
    </View>
  );
}
