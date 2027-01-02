import type { Definition, Nodes } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { Fragment, type ReactNode, useMemo, useState } from "react";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { tabular, textStyle, useTheme, withAlpha } from "../../theme";
import { actionToast } from "../action-toast";
import { figureShares, leadingBlocks } from "./figures";

function safeLink(value: string) {
  try {
    const url = new URL(value);
    if (["https:", "http:", "mailto:"].includes(url.protocol)) return url.href;
  } catch {
    // A relative reference has no external destination in the native transcript.
  }
  return undefined;
}

/** An answer no longer than an amount or a date. */
const isShort = (cell: Nodes | undefined) =>
  (cell?.position?.end.offset ?? 99) - (cell?.position?.start.offset ?? 0) <= 20;

/**
 * A message's words. The person's stay exactly as typed. An agent's are Markdown, drawn the same way
 * in every chat, on the iPhone, in the browser and on the Mac.
 */
export function MessageBody({
  text,
  mine,
  color,
  tint = color,
  brief = false,
}: {
  text: string;
  mine: boolean;
  color: string;
  /** What the bars beside comparable amounts are drawn in. */
  tint?: string;
  /** Shows the start of a long reply, and the rest when asked. */
  brief?: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const doc = useMemo(
    () =>
      mine
        ? null
        : fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }),
    [mine, text],
  );
  // A paragraph keeps its height. Only words beside other words give way, and then in width.
  const words = { ...textStyle.callout, color };
  const normal = { ...words, flexShrink: 1 };
  if (!doc)
    return (
      <Text selectable style={words}>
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
            style={[
              words,
              {
                fontFamily: "Menlo",
                fontSize: 13,
                backgroundColor: theme.canvas,
                borderRadius: 10,
                padding: 10,
              },
            ]}
          >
            {node.value}
          </Text>
        );
      case "paragraph":
        return (
          <Text selectable style={words}>
            {children()}
          </Text>
        );
      case "heading":
        return (
          <Text
            selectable
            accessibilityRole="header"
            style={[words, { fontSize: node.depth < 3 ? 18 : 16, fontWeight: "700" }]}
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
            {...(Platform.OS === "web"
              ? // A real link, so the browser can open, copy or preview it.
                { href: url, hrefAttrs: { target: "_blank", rel: "noopener noreferrer" } }
              : {
                  onPress: () => {
                    void Linking.openURL(url).catch(() =>
                      actionToast("Couldn’t open this link.").error(),
                    );
                  },
                })}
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
          <View style={{ backgroundColor: theme.canvas, borderRadius: 12, padding: 10, gap: 6 }}>
            {children()}
          </View>
        );
      case "list":
        return (
          <View style={{ gap: 4 }}>
            {node.children.map((item, i) => (
              <View key={item.position?.start.offset ?? i} style={{ flexDirection: "row", gap: 6 }}>
                <Text style={words}>
                  {item.checked != null
                    ? item.checked
                      ? "☑"
                      : "☐"
                    : node.ordered
                      ? String((node.start ?? 1) + i) + "."
                      : "•"}
                </Text>
                {/* As wide as its words, so a bubble that fits them is measured right on iPhone. */}
                <View style={{ flexShrink: 1, minWidth: 0, gap: 4 }}>{render(item)}</View>
              </View>
            ))}
          </View>
        );
      case "table": {
        const [header, ...rows] = node.children;
        // Two columns are a name and its answer, so they read as one line each.
        if (rows.length > 0 && node.children.every((row) => row.children.length === 2)) {
          const shares = figureShares(node);
          return (
            <View style={{ gap: 10, paddingVertical: 4 }}>
              {header && (
                <View style={{ flexDirection: "row", gap: 16, justifyContent: "space-between" }}>
                  {header.children.map((cell, i) => (
                    <Text
                      key={cell.position?.start.offset ?? i}
                      style={[textStyle.caption, { color: theme.secondary, flexShrink: 1 }]}
                    >
                      {render(cell)}
                    </Text>
                  ))}
                </View>
              )}
              {rows.map((row, i) => (
                <View key={row.position?.start.offset ?? i} style={{ gap: 5 }}>
                  <View style={{ flexDirection: "row", gap: 16, justifyContent: "space-between" }}>
                    <Text selectable style={normal}>
                      {row.children[0] && render(row.children[0])}
                    </Text>
                    <Text
                      selectable
                      style={[
                        // An amount stays on one line, and the name beside it wraps instead.
                        isShort(row.children[1]) ? words : normal,
                        tabular,
                        { fontWeight: "600", textAlign: "right" },
                      ]}
                    >
                      {row.children[1] && render(row.children[1])}
                    </Text>
                  </View>
                  {shares && (
                    <View
                      // The amount above says it.
                      aria-hidden
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                      style={{
                        height: 6,
                        borderRadius: 3,
                        overflow: "hidden",
                        backgroundColor: withAlpha(tint, 0.14),
                      }}
                    >
                      <View
                        style={{
                          width: `${(shares[i] ?? 0) * 100}%`,
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: tint,
                        }}
                      />
                    </View>
                  )}
                </View>
              ))}
            </View>
          );
        }
        return (
          <View style={{ gap: 8 }}>
            {rows.map((row, i) => (
              <View
                key={row.position?.start.offset ?? i}
                style={{ borderTopWidth: 1, borderColor: theme.line, paddingTop: 6 }}
              >
                {row.children.map((cell, j) => (
                  <Text selectable key={cell.position?.start.offset ?? j} style={words}>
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
              <Text selectable style={words}>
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
  const shown = brief && !open ? leadingBlocks(doc.children) : doc.children.length;
  return (
    <View style={{ minWidth: 0, gap: 8 }}>
      {render({ ...doc, children: doc.children.slice(0, shown) })}
      {shown < doc.children.length && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Shows the rest of this message"
          hitSlop={8}
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            alignSelf: "flex-start",
            minHeight: 28,
            justifyContent: "center",
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={[textStyle.subheadline, { color: theme.secondary, fontWeight: "600" }]}>
            Show more
          </Text>
        </Pressable>
      )}
    </View>
  );
}
