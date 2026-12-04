import type { MailThreadSummary } from "@personal-os/domain";
import { decodeHTMLStrict } from "entities";
import { Platform, Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { spacing, touchTarget, useTheme, workspaceColor } from "../../theme";
import { actionsKey, messageTime, senderName } from "./logic";
import { decodeMailPreview } from "./message-content";

/** Keep each sender's color stable when other conversations enter or leave the list. */
function senderColor(address: string, theme: ReturnType<typeof useTheme>) {
  const colors = [
    workspaceColor(theme, "mail"),
    workspaceColor(theme, "tasks"),
    theme.information,
    theme.success,
    theme.warning,
  ];
  let hash = 0;
  for (const character of address.toLowerCase())
    hash = (Math.imul(31, hash) + character.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length] as string;
}

export function ThreadRow({
  thread,
  decision = false,
  wake,
  actions,
  selecting = false,
  marked = false,
  onOpen,
  onSelect,
}: {
  thread: MailThreadSummary;
  decision?: boolean;
  wake?: string;
  actions: readonly RowAction[];
  selecting?: boolean;
  marked?: boolean;
  onOpen: () => void;
  onSelect?: () => void;
}) {
  const t = useTheme();
  const accent = workspaceColor(t, "mail");
  const sender = senderName(thread.from);
  const avatarColor = senderColor(thread.from.address, t);
  const initial = (sender.match(/[\p{L}\p{N}]/u) ??
    thread.from.address.match(/[\p{L}\p{N}]/u))?.[0]?.toLocaleUpperCase();
  const subject = decodeHTMLStrict(thread.subject) || "No subject";
  const preview = decodeMailPreview(thread.snippet);
  const time = messageTime(thread.receivedAt);
  const star = actions.find((action) => action.id === "star");
  const remaining = actions.filter((action) => action.id !== "star");
  return (
    <View
      style={{
        backgroundColor: t.canvas,
        flexDirection: "row",
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[
            thread.unread ? "Unread" : "",
            thread.starred ? "Starred" : "",
            decision ? "Decision needed" : "",
            thread.agentDiscussedAt ? "Shared in Agent Chat" : "",
            sender,
            subject,
            preview,
            time,
            thread.messageCount > 1 ? `${thread.messageCount} messages` : "",
            wake ? `Returns ${wake}` : "",
          ]
            .filter(Boolean)
            .join(". ")}
          accessibilityHint={
            selecting
              ? "Selects or deselects the conversation."
              : "Opens the conversation. Touch and hold to select it."
          }
          accessibilityState={selecting ? { selected: marked } : undefined}
          onPress={selecting && onSelect ? onSelect : onOpen}
          onLongPress={onSelect}
          style={{ minHeight: 60, minWidth: 0, flexDirection: "row", gap: spacing.md }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: selecting ? (marked ? accent : t.surface) : `${avatarColor}24`,
              borderColor: t.secondary,
              borderWidth: selecting && !marked ? 1 : 0,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {selecting ? (
              marked && <Icon name="check" size={20} color={t.canvas} />
            ) : initial ? (
              <Text
                numberOfLines={1}
                style={{ color: avatarColor, fontWeight: "600", fontSize: 17 }}
              >
                {initial}
              </Text>
            ) : (
              <Icon name="mail" size={19} color={avatarColor} />
            )}
            {!selecting && thread.unread && (
              <View
                style={{
                  position: "absolute",
                  right: 0,
                  bottom: 0,
                  width: 11,
                  height: 11,
                  borderRadius: 6,
                  backgroundColor: t.information,
                  borderWidth: 2,
                  borderColor: t.canvas,
                }}
              />
            )}
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm }}>
              <Text
                numberOfLines={1}
                style={{
                  color: t.ink,
                  flex: 1,
                  fontSize: 16,
                  fontWeight: thread.unread ? "700" : "500",
                }}
              >
                {sender}
              </Text>
              {decision && <Icon name="hand" size={15} color={accent} />}
              {thread.agentDiscussedAt && <Icon name="comment" size={15} color={t.secondary} />}
              <Text
                style={{
                  color: thread.unread ? t.ink : t.secondary,
                  fontSize: 12,
                  fontWeight: thread.unread ? "600" : "400",
                }}
              >
                {time}
              </Text>
            </View>
            <View style={{ paddingRight: !selecting && star ? touchTarget : 0 }}>
              <Text
                numberOfLines={2}
                style={{ color: t.ink, fontSize: 15, fontWeight: thread.unread ? "700" : "400" }}
              >
                {subject}
                {thread.messageCount > 1 ? ` · ${thread.messageCount}` : ""}
              </Text>
              {preview ? (
                <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
                  {preview}
                </Text>
              ) : null}
            </View>
            {wake && <Text style={{ color: accent, fontSize: 13 }}>Returns {wake}</Text>}
          </View>
        </Pressable>
        {!selecting && star && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={thread.starred ? `Remove star from ${subject}` : `Star ${subject}`}
            accessibilityState={{ selected: thread.starred, disabled: !!star.disabled }}
            disabled={star.disabled}
            onPress={star.onPress}
            style={{
              position: "absolute",
              right: 0,
              bottom: 0,
              width: touchTarget,
              height: touchTarget,
              alignItems: "flex-end",
              justifyContent: "center",
              opacity: star.disabled ? 0.45 : 1,
            }}
          >
            <Icon
              name="star"
              size={20}
              filled={thread.starred}
              color={thread.starred ? t.warning : t.secondary}
            />
          </Pressable>
        )}
      </View>
      {!selecting && Platform.OS !== "ios" && (
        <RowActions
          key={actionsKey(remaining)}
          label={`Actions for ${subject}`}
          actions={remaining}
        />
      )}
    </View>
  );
}
