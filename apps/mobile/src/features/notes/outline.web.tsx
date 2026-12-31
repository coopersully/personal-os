import { type NoteBlock, namedInline } from "@personal-os/domain";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../../theme";
import { foldedBlocks } from "./editing";
import type { OutlineProps } from "./outline";
import { recordName } from "./record-title";

/** The page's column, and a margin wide enough for headings to be read in. */
const roomFor = 720 + 2 * 200;
/** With fewer, the page is its own outline. */
const fewest = 3;
/** A heading this far from the top is the one being read under. */
const reading = 150;

/** Every heading that shows, so none inside a folded section. */
export const headingsOf = (
  blocks: readonly NoteBlock[],
  folded: OutlineProps["folded"],
  records: OutlineProps["records"],
) => {
  const hidden = foldedBlocks(blocks, folded);
  return blocks.flatMap((block) => {
    if (block.type !== "heading" || hidden.has(block.id)) return [];
    const title = namedInline(block.text, recordName(records)).trim();
    return title ? [{ id: block.id, title, level: block.level }] : [];
  });
};

/** The page's headings in the margin beside it. A press goes to one, and the one in view is ink. */
export function Outline({ blocks, folded, records, root, width }: OutlineProps) {
  const t = useTheme();
  const headings = useMemo(() => headingsOf(blocks, folded, records), [blocks, folded, records]);
  const shown = width >= roomFor && headings.length >= fewest;
  const names = headings.map(({ id }) => id).join();
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const page = root.current as unknown as HTMLElement | null;
    if (!shown || !page) return;
    const ids = names.split(",");
    let frame = 0;
    const look = () => {
      frame = 0;
      const top = page.getBoundingClientRect().top + reading;
      const above = ids.filter((id) => {
        const rect = place(page, id)?.getBoundingClientRect();
        return rect?.height && rect.top <= top;
      });
      setAt(above.at(-1) ?? ids[0] ?? null);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(look);
    };
    look();
    page.addEventListener("scroll", onScroll, true);
    return () => {
      page.removeEventListener("scroll", onScroll, true);
      cancelAnimationFrame(frame);
    };
  }, [root, shown, names]);
  if (!shown) return null;
  const least = Math.min(...headings.map(({ level }) => level));
  return (
    <View
      role="navigation"
      aria-label="On this page"
      style={{
        position: "absolute",
        right: 16,
        top: 112,
        width: (width - 720) / 2 - 32,
        maxWidth: 240,
        maxHeight: "70%",
        overflow: "scroll",
      }}
    >
      {headings.map(({ id, title, level }) => (
        <Pressable
          key={id}
          accessibilityRole="link"
          accessibilityLabel={title}
          aria-current={at === id ? "location" : undefined}
          onPress={() => {
            const page = root.current as unknown as HTMLElement | null;
            const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            if (page)
              place(page, id)?.scrollIntoView({
                block: "start",
                behavior: still ? "auto" : "smooth",
              });
          }}
          style={{ paddingVertical: 4, paddingLeft: (level - least) * 12 }}
        >
          <Text
            numberOfLines={1}
            style={{ color: at === id ? t.ink : t.secondary, fontSize: 13, lineHeight: 18 }}
          >
            {title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
const place = (page: HTMLElement, id: string) =>
  page.querySelector<HTMLElement>(`[data-block="${CSS.escape(id)}"]`);
