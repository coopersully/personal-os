import { type MailMessage, readableText } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { spacing, touchTarget, useTheme } from "../../theme";
import { messageTime, senderName } from "./logic";
import { SenderAvatar } from "./sender-avatar";

/** More earlier messages than this fold into one row before they are listed. */
export const EARLIER_SHOWN = 3;

/** An earlier message on one line: who wrote it, how it starts and when. A tap opens it. */
export function FoldedMessage({ message, open }: { message: MailMessage; open: () => void }) {
  const t = useTheme();
  const sender = senderName(message.from);
  const start = readableText(message.bodyText).replace(/\s+/g, " ").trim().slice(0, 140);
  const time = messageTime(message.receivedAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${sender}, ${time}. ${start}`}
      accessibilityHint="Opens this message"
      onPress={open}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <SenderAvatar from={message.from} size={32} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
          {sender}
        </Text>
        <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
          {start}
        </Text>
      </View>
      <Text style={{ color: t.secondary, fontSize: 13 }}>{time}</Text>
    </Pressable>
  );
}

export function EarlierMessages({ count, show }: { count: number; show: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={show}
      style={{ minHeight: touchTarget, justifyContent: "center" }}
    >
      <Text style={{ color: t.secondary, fontSize: 15, fontWeight: "600" }}>
        {count} earlier messages
      </Text>
    </Pressable>
  );
}
