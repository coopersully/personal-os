import type { Definition, Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { Fragment, type ReactNode, useMemo } from "react";
import { Linking, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useTheme } from "../../theme";

const notice = actionToast("Open link");

function safeLink(value: string) {
  try {
    const url = new URL(value);
    if (["https:", "http:", "mailto:"].includes(url.protocol)) return url.href;
  } catch {
    // A relative reference has no external destination in the native transcript.
  }
  return undefined;
}

export function ChatBubble({
  text,
  mine,
  children,
}: {
  text: string;
  mine: boolean;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        maxWidth: "100%",
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 14,
        backgroundColor: mine ? theme.ink : `${theme.ink}0C`,
      }}
    >
      <MessageBody text={text} mine={mine} color={mine ? theme.canvas : theme.ink} />
      {children}
    </View>
  );
}

export function MessageBody({ text, mine, color }: { text: string; mine: boolean; color: string }) {
  const theme = useTheme();
  const doc = useMemo(
    () =>
      mine
        ? null
        : fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }),
    [mine, text],
  );
  const normal = { color, lineHeight: 21, flexShrink: 1 };
  if (!doc)
    return (
      <Text selectable style={normal}>
        {text}
      </Text>
    );
  const definitions = new Map<string, Definition>();
  function collect(node: Nodes) {
    if (node.type === "definition") definitions.set(node.identifier, node);
    else if ("children" in node) node.children.forEach(collect);
  }
  collect(doc);
  function render(node: Nodes): ReactNode {
    const children = () =>
      "children" in node
        ? node.children.map((child, i) => (
            <Fragment key={child.position?.start.offset ?? i}>{render(child)}</Fragment>
          ))
        : null;
    switch (node.type) {
      case "text":
        return node.value;
      case "break":
        return "\n";
      case "strong":
        return <Text style={{ fontWeight: "700" }}>{children()}</Text>;
      case "emphasis":
        return <Text style={{ fontStyle: "italic" }}>{children()}</Text>;
      case "delete":
        return <Text style={{ textDecorationLine: "line-through" }}>{children()}</Text>;
      case "inlineCode":
        return <Text style={{ fontFamily: "Menlo" }}>{node.value}</Text>;
      case "code":
        return (
          <Text
            selectable
            style={[normal, { fontFamily: "Menlo", backgroundColor: theme.surface, padding: 8 }]}
          >
            {node.value}
          </Text>
        );
      case "paragraph":
        return (
          <Text selectable style={normal}>
            {children()}
          </Text>
        );
      case "heading":
        return (
          <Text
            selectable
            accessibilityRole="header"
            style={[normal, { fontSize: node.depth < 3 ? 18 : 16, fontWeight: "700" }]}
          >
            {children()}
          </Text>
        );
      case "link":
      case "linkReference": {
        const url = safeLink(
          node.type === "link" ? node.url : (definitions.get(node.identifier)?.url ?? ""),
        );
        if (!url) return children();
        return (
          <Text
            accessibilityRole="link"
            style={{ color: theme.information, textDecorationLine: "underline" }}
            onPress={() => {
              void Linking.openURL(url).catch(() => notice.error("Couldn’t open this link."));
            }}
          >
            {children()}
          </Text>
        );
      }
      case "image":
      case "imageReference":
        return node.alt ?? "";
      case "blockquote":
        return (
          <View style={{ borderLeftWidth: 2, borderColor: theme.line, paddingLeft: 10, gap: 6 }}>
            {children()}
          </View>
        );
      case "list":
        return (
          <View style={{ gap: 4 }}>
            {node.children.map((item, i) => (
              <View key={item.position?.start.offset ?? i} style={{ flexDirection: "row", gap: 6 }}>
                <Text style={normal}>
                  {item.checked != null
                    ? item.checked
                      ? "☑"
                      : "☐"
                    : node.ordered
                      ? String((node.start ?? 1) + i) + "."
                      : "•"}
                </Text>
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>{render(item)}</View>
              </View>
            ))}
          </View>
        );
      case "table": {
        const [header, ...rows] = node.children;
        return (
          <View style={{ gap: 8 }}>
            {rows.map((row, i) => (
              <View
                key={row.position?.start.offset ?? i}
                style={{ borderTopWidth: 1, borderColor: theme.line, paddingTop: 6 }}
              >
                {row.children.map((cell, j) => (
                  <Text selectable key={cell.position?.start.offset ?? j} style={normal}>
                    {header?.children[j] && (
                      <Text style={{ fontWeight: "600" }}>
                        {render(header.children[j])}
                        {": "}
                      </Text>
                    )}
                    {render(cell)}
                  </Text>
                ))}
              </View>
            ))}
            {rows.length === 0 && header && (
              <Text selectable style={normal}>
                {header.children.map((cell, i) => (
                  <Text key={cell.position?.start.offset ?? i}>
                    {i ? " · " : ""}
                    {render(cell)}
                  </Text>
                ))}
              </Text>
            )}
          </View>
        );
      }
      case "thematicBreak":
        return <View style={{ borderBottomWidth: 1, borderColor: theme.line }} />;
      case "html":
      case "definition":
        return null;
      default:
        return children();
    }
  }
  return <View style={{ minWidth: 0, flexShrink: 1, gap: 6 }}>{render(doc)}</View>;
}
