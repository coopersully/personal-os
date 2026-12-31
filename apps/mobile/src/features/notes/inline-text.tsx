import {
  type InlineSpan,
  type InlineStyle,
  inlinePieces,
  type NoteRecord,
  parseInline,
  parseNoteRecordHref,
} from "@personal-os/domain";
import { memo, useMemo } from "react";
import {
  Linking,
  Platform,
  type StyleProp,
  Text,
  type TextProps,
  type TextStyle,
} from "react-native";
import { actionToast } from "../../components/action-toast";
import { useTheme, withAlpha, workspaceColor } from "../../theme";
import { openNote, openRecord } from "./open";

export const monospace = Platform.select({
  web: "ui-monospace, Menlo, Consolas, monospace",
  default: "Menlo",
});

export function openLink(href: string, beside = false) {
  const record = parseNoteRecordHref(href);
  if (record?.kind === "page") return openNote(record.id, beside);
  if (record) return openRecord(record);
  void Linking.openURL(href).catch(() =>
    actionToast("Couldn’t open this link").error("Check the address and try again."),
  );
}

/** How words with these marks look. */
const inlineLook = (t: ReturnType<typeof useTheme>, span: InlineStyle): TextStyle => ({
  ...(span.bold && { fontWeight: "700" }),
  ...(span.italic && { fontStyle: "italic" }),
  ...((span.strike || span.u || span.href) && {
    textDecorationLine: span.strike
      ? span.u || span.href
        ? "underline line-through"
        : "line-through"
      : "underline",
  }),
  ...((span.code || span.kbd) && {
    fontFamily: monospace,
    fontSize: 15,
    backgroundColor: withAlpha(t.ink, 0.07),
  }),
  ...(span.mark && { backgroundColor: withAlpha(t.notes, t.dark ? 0.5 : 0.22) }),
  ...((span.sub || span.sup) && { fontSize: 12 }),
  // A link keeps the ink of the words around it, over a line in the workspace's color.
  ...(span.href && {
    fontWeight: span.bold ? "700" : "500",
    textDecorationColor: workspaceColor(t, "notes"),
  }),
});

/**
 * What is in a field while it is written: every letter of the source, with the words looking like
 * they will and the marks stepped back.
 */
export const WrittenText = memo(function WrittenText({ source }: { source: string }) {
  const t = useTheme();
  return inlinePieces(source).map(({ text, sign, ...style }, index) => (
    <Text
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text have no other name.
      key={index}
      style={sign ? { color: withAlpha(t.ink, 0.32) } : inlineLook(t, style)}
    >
      {text}
    </Text>
  ));
});

/** Inline Markdown, drawn. Links open; everything else is the block's own to handle. */
export const InlineText = memo(function InlineText({
  source,
  style,
  records,
  onTextLayout,
}: {
  source: string;
  style?: StyleProp<TextStyle>;
  /** What the records it links to are called now. */
  records?: ReadonlyMap<string, NoteRecord> | undefined;
  onTextLayout?: TextProps["onTextLayout"];
}) {
  const t = useTheme();
  const spans = useMemo(() => parseInline(source), [source]);
  const look = (span: InlineSpan) => inlineLook(t, span);
  return (
    <Text style={style} {...(onTextLayout && { onTextLayout })}>
      {spans.map((span, index) => {
        const { href } = span;
        const record = href ? records?.get(href) : undefined;
        // A link without words of its own shows what its record is called.
        const words = record?.state === "ok" && !span.text.trim() ? record.title : span.text;
        return (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: pieces of one text have no other name.
            key={index}
            style={look(span)}
            {...(href && {
              accessibilityRole: "link" as const,
              onPress: () => openLink(href),
              suppressHighlighting: true,
            })}
          >
            {words}
          </Text>
        );
      })}
      {/* An empty line is as tall as a full one. */}
      {!spans.length && "\u200b"}
    </Text>
  );
});
