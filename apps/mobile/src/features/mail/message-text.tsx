import { useMemo } from "react";
import { Linking, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { spacing, useTheme } from "../../theme";
import { mailParagraphs } from "./message-content";

export function MailMessageText({
  source,
  html,
  onComposeEmail,
}: {
  source: string;
  html?: string | undefined;
  onComposeEmail?: ((url: string) => void) | undefined;
}) {
  const t = useTheme();
  const open = (href: string) => {
    if (onComposeEmail && href.startsWith("mailto:")) return onComposeEmail(href);
    void Linking.openURL(href).catch(() => actionToast("Couldn’t open this link.").error());
  };
  const paragraphs = useMemo(() => {
    const rich = html ? mailParagraphs(html, true) : [];
    return rich.length ? rich : mailParagraphs(source);
  }, [html, source]);
  if (!paragraphs.length)
    return <Text style={{ color: t.secondary }}>This message has no text content.</Text>;
  return (
    <View style={{ gap: spacing.md }}>
      {paragraphs.map(({ kind, runs }, index) => (
        <Text
          // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs are positions in one immutable email.
          key={index}
          selectable
          accessibilityRole={kind === "heading" ? "header" : undefined}
          style={[
            { color: t.ink, fontSize: 17, lineHeight: 25 },
            kind === "heading" && { fontSize: 21, lineHeight: 27, fontWeight: "700" },
            kind === "quote" && {
              paddingLeft: spacing.md,
              color: t.secondary,
              borderLeftWidth: 2,
              borderColor: t.line,
            },
            kind === "pre" && { fontFamily: "Menlo", fontSize: 15 },
          ]}
        >
          {runs.map(({ text, bold, italic, href }, runIndex) => (
            <Text
              // biome-ignore lint/suspicious/noArrayIndexKey: identical inline runs may recur in one fixed paragraph.
              key={runIndex}
              accessibilityRole={href ? "link" : undefined}
              onPress={href ? () => open(href) : undefined}
              style={[
                bold && { fontWeight: "700" },
                italic && { fontStyle: "italic" },
                Boolean(href) && { textDecorationLine: "underline", color: t.information },
              ]}
            >
              {text}
            </Text>
          ))}
        </Text>
      ))}
    </View>
  );
}
