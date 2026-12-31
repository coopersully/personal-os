import type { PropsWithChildren } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { touchTarget, useTheme } from "../../theme";
import { Icon } from "../icons";
import { DraftInput } from "./draft-input";
import { type ChatChannel, chatRecipient, chatTint, chatVoices } from "./voice";

/** The message field, the same in every chat. What is attached to the message goes inside it. */
export function ChatComposer({
  channel,
  value,
  enabled,
  canSend,
  pending = false,
  maxLength,
  onChange,
  onSend,
  children,
}: PropsWithChildren<{
  channel: ChatChannel;
  value: string;
  enabled: boolean;
  canSend: boolean;
  pending?: boolean;
  maxLength: number;
  onChange: (text: string) => void;
  onSend: () => void;
}>) {
  const t = useTheme();
  const tint = chatTint(t, channel);
  return (
    <View
      style={{
        backgroundColor: t.surface,
        borderRadius: 24,
        borderCurve: "continuous",
        overflow: "hidden",
      }}
    >
      {children}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          minHeight: 48,
          paddingLeft: 8,
          paddingRight: 2,
          paddingVertical: 2,
        }}
      >
        <DraftInput
          value={value}
          enabled={enabled}
          maxLength={maxLength}
          label={`Message ${chatRecipient(channel)}`}
          hint={chatVoices[channel].ask}
          change={onChange}
          submit={() => {
            if (canSend) onSend();
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          accessibilityState={{ disabled: !canSend, busy: pending }}
          disabled={!canSend}
          onPress={onSend}
          style={({ pressed }) => ({
            width: touchTarget,
            height: touchTarget,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <View
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: canSend || pending ? tint.fill : t.pressed,
            }}
          >
            {pending ? (
              <ActivityIndicator color={tint.ink} />
            ) : (
              <Icon name="arrowUp" size={18} color={canSend ? tint.ink : t.secondary} />
            )}
          </View>
        </Pressable>
      </View>
    </View>
  );
}
