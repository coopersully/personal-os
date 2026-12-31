import type { MailThreadSummary, WorkspacePreferences } from "@personal-os/domain";
import { decodeHTMLStrict } from "entities";
import { Platform, Pressable, Text, useWindowDimensions, View } from "react-native";
import { HoldPressable } from "../../components/hold-pressable";
import { Icon } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { RowActions } from "../../components/row-actions";
import { spacing, touchTarget, useTheme, workspaceColor } from "../../theme";
import { messageTime, senderName } from "./logic";
import { decodeMailPreview } from "./message-content";

import { SenderAvatar } from "./sender-avatar";

/** The phone lines rows up with the page above them; the browser's selected row needs its inset. */
export const threadRowInset = Platform.OS === "web" ? spacing.md : spacing.page;

export function ThreadRow({
  thread,
  decision = false,
  wake,
  actions,
  selecting = false,
  marked = false,
  active = false,
  size = "comfortable",
  onOpen,
  onSelect,
  hold,
}: {
  thread: MailThreadSummary;
  decision?: boolean;
  wake?: string;
  actions: readonly RowAction[];
  selecting?: boolean;
  marked?: boolean;
  /** The conversation the split view's reader is showing. */
  active?: boolean;
  /** Row size in Settings: smaller rows leave out the preview, larger ones show more of it. */
  size?: WorkspacePreferences<"mail">["mailListDensity"];
  onOpen: () => void;
  onSelect?: () => void;
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[];
}) {
  const t = useTheme();
  // At accessibility text sizes the date takes its own line, so the name keeps the first.
  const large = useWindowDimensions().fontScale > 1.4;
  const accent = workspaceColor(t, "mail");
  const sender = senderName(thread.from);
  const subject = decodeHTMLStrict(thread.subject) || "No subject";
  const preview = thread.match
    ? [senderName(thread.match.from), messageTime(thread.match.receivedAt), thread.match.filename]
        .filter(Boolean)
        .join(" · ")
    : decodeMailPreview(thread.snippet);
  const small = size === "compact";
  const time = messageTime(thread.receivedAt);
  const star = actions.find((action) => action.id === "star");
  const remaining = actions.filter((action) => action.id !== "star");
  const date = (
    <Text
      style={{
        color: thread.unread ? t.ink : t.secondary,
        fontSize: 12,
        fontWeight: thread.unread ? "600" : "400",
      }}
    >
      {time}
    </Text>
  );
  return (
    <View
      style={{
        backgroundColor: active ? t.surface : t.canvas,
        flexDirection: "row",
        paddingHorizontal: threadRowInset,
        paddingVertical: small ? 2 : size === "expanded" ? spacing.md : spacing.sm,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <HoldPressable
          hold={selecting ? undefined : hold}
          name={subject}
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
            selecting ? "Selects or deselects the conversation." : "Opens the conversation."
          }
          accessibilityState={
            selecting ? { selected: marked } : active ? { selected: true } : undefined
          }
          {...(selecting ? { "aria-selected": marked } : active && { "aria-selected": true })}
          onPress={selecting && onSelect ? onSelect : onOpen}
          style={({ pressed }) => ({
            minHeight: small ? touchTarget : 60,
            minWidth: 0,
            flexDirection: "row",
            gap: spacing.md,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: selecting ? (marked ? accent : t.surface) : undefined,
              borderColor: t.secondary,
              borderWidth: selecting && !marked ? 1 : 0,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {selecting ? (
              marked && <Icon name="check" size={20} color={t.canvas} />
            ) : (
              <SenderAvatar from={thread.from} />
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
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
              <Text
                numberOfLines={large ? 2 : 1}
                style={{
                  color: t.ink,
                  flex: 1,
                  fontSize: 16,
                  fontWeight: thread.unread ? "700" : "500",
                }}
              >
                {sender}
              </Text>
              {decision && (
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: accent,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="hand" size={13} color="#fff" />
                </View>
              )}
              {thread.agentDiscussedAt && <Icon name="comment" size={15} color={t.secondary} />}
              {!large && date}
            </View>
            {large && date}
            <View style={{ paddingRight: !selecting && star ? touchTarget : 0 }}>
              <Text
                numberOfLines={small || Platform.OS === "web" ? 1 : 2}
                style={{ color: t.ink, fontSize: 15, fontWeight: thread.unread ? "700" : "400" }}
              >
                {subject}
                {thread.messageCount > 1 ? ` · ${thread.messageCount}` : ""}
              </Text>
              {preview && (!small || thread.match) ? (
                <Text
                  numberOfLines={size === "expanded" ? 2 : 1}
                  style={{ color: t.secondary, fontSize: 14 }}
                >
                  {preview}
                </Text>
              ) : null}
            </View>
            {wake && <Text style={{ color: accent, fontSize: 13 }}>Returns {wake}</Text>}
          </View>
        </HoldPressable>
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
        <RowActions label={`Actions for ${subject}`} actions={remaining} />
      )}
    </View>
  );
}
