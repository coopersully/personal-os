import { type Href, router } from "expo-router";
import { type PropsWithChildren, type ReactNode, useEffect, useRef } from "react";
import {
  Animated,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from "react-native";
import { textStyle, touchTarget, useTheme, withAlpha } from "../../theme";
import { ColorTile } from "../color-tile";
import { Icon, type IconName } from "../icons";
import { Arrived, motionIsStill } from "../motion";
import { Placeholder } from "../placeholder";
import { type ChatChannel, chatTint, chatVoices } from "./voice";

const bubble = 20;
/** The corner next to the edge it was sent from, on the last bubble of a group. */
const tail = 6;

/** The workspace's round mark: who is speaking, without a word to read. */
function ChatMark({ channel, size }: { channel: ChatChannel; size: number }) {
  const { icon, tile } = chatVoices[channel];
  return (
    <View style={{ borderRadius: size / 2, overflow: "hidden" }}>
      <ColorTile icon={icon} tile={tile} size={size} filled />
    </View>
  );
}

/** What the first load shows: two bubbles where the newest messages will be. */
export function ChatLoading() {
  const t = useTheme();
  return (
    <View style={{ flexGrow: 1, justifyContent: "flex-end" }}>
      <Placeholder label="Loading conversation">
        <View style={{ gap: 12 }}>
          {(
            [
              ["flex-end", "46%", 41],
              ["flex-start", "78%", 104],
            ] as const
          ).map(([alignSelf, width, height]) => (
            <View
              key={alignSelf}
              style={{ alignSelf, width, height, borderRadius: bubble, backgroundColor: t.surface }}
            />
          ))}
        </View>
      </Placeholder>
    </View>
  );
}

/** One line over the messages: earlier ones, or another try. */
export function ChatLink({
  label,
  disabled = false,
  busy = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  /** Says so in place while it loads what was asked for. */
  busy?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        alignSelf: "center",
        justifyContent: "center",
        paddingHorizontal: 16,
        opacity: pressed || disabled || busy ? 0.6 : 1,
      })}
    >
      <Text style={[textStyle.subheadline, { fontWeight: "600", color: t.secondary }]}>
        {busy ? "Loading…" : label}
      </Text>
    </Pressable>
  );
}

/** The time above the first message and after a long pause. */
export function ChatTime({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Text
      style={[
        textStyle.caption,
        { alignSelf: "center", color: t.secondary, paddingTop: 16, paddingBottom: 4 },
      ]}
    >
      {children}
    </Text>
  );
}

/**
 * One message. The person's are on the right in the workspace's color; the agent's are on the left
 * under its mark and name, which show once for each group.
 */
export function ChatMessage({
  channel,
  mine,
  first,
  last,
  joins = false,
  marked = false,
  label,
  run,
  above,
  children,
  below,
  onLayout,
}: PropsWithChildren<{
  channel: ChatChannel;
  mine: boolean;
  /** Where it stands in its group. */
  first: boolean;
  last: boolean;
  /** It was written while the chat was open. */
  joins?: boolean;
  /** The message a link pointed at. */
  marked?: boolean;
  label?: string | undefined;
  /** Which run answered, such as "Mail agent on Codex". */
  run?: string | null | undefined;
  above?: ReactNode;
  /** Drawn under the bubble, as wide as the page. */
  below?: ReactNode;
  onLayout?: ((event: LayoutChangeEvent) => void) | undefined;
}>) {
  const t = useTheme();
  const { name } = chatVoices[channel];
  const answeredBy = run?.trim();
  return (
    <Arrived
      plays={joins}
      accessibilityLabel={label}
      onLayout={onLayout}
      style={{ gap: 4, marginTop: first ? 12 : 0, alignItems: mine ? "flex-end" : "flex-start" }}
    >
      {!mine && first && (
        <View
          accessible
          accessibilityLabel={answeredBy ? `${name}, answered by ${answeredBy}` : name}
          style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingBottom: 2 }}
        >
          <ChatMark channel={channel} size={22} />
          <Text style={[textStyle.footnote, { fontWeight: "600", color: t.ink }]}>{name}</Text>
        </View>
      )}
      {above}
      <View
        style={{
          maxWidth: mine ? "84%" : "94%",
          minWidth: 0,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: bubble,
          borderCurve: "continuous",
          ...(last &&
            (mine ? { borderBottomRightRadius: tail } : { borderBottomLeftRadius: tail })),
          backgroundColor: mine ? chatTint(t, channel).fill : t.surface,
          ...(marked && { borderWidth: 2, borderColor: chatTint(t, channel).fill }),
        }}
      >
        {children}
      </View>
      {!mine && last && answeredBy && (
        <Text
          // Read once, with the name.
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          numberOfLines={1}
          style={[textStyle.caption, { color: t.secondary, paddingHorizontal: 4 }]}
        >
          Answered by {answeredBy}
        </Text>
      )}
      {below}
    </Arrived>
  );
}

/** What a reply points at: the bill, the task, the page. Each one opens it. */
export type ChatRecord = {
  key: string;
  label: string;
  icon: IconName;
  accessibilityLabel?: string;
  link?: boolean;
  onPress: () => void;
};
export function ChatRecords({ records }: { records: readonly ChatRecord[] }) {
  const t = useTheme();
  if (!records.length) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
      {records.map(({ key, label, icon, accessibilityLabel, link, onPress }) => (
        <Pressable
          key={key}
          accessibilityRole={link ? "link" : "button"}
          accessibilityLabel={accessibilityLabel}
          hitSlop={4}
          onPress={onPress}
          style={({ pressed }) => ({
            maxWidth: "100%",
            minHeight: 36,
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            paddingLeft: 11,
            paddingRight: 13,
            paddingVertical: 7,
            borderRadius: 18,
            backgroundColor: t.canvas,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Icon name={icon} size={16} color={t.secondary} />
          <Text
            numberOfLines={2}
            style={[textStyle.subheadline, { flexShrink: 1, fontWeight: "500", color: t.ink }]}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A chat with nothing in it yet. The questions it suggests are over the message field. */
export function ChatWelcome({ channel }: { channel: ChatChannel }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 14, paddingVertical: 24 }}>
      <ChatMark channel={channel} size={64} />
      <Text
        accessibilityRole="header"
        style={[textStyle.title2, { color: t.ink, textAlign: "center" }]}
      >
        {chatVoices[channel].ask}
      </Text>
    </View>
  );
}

/** Questions to start with. A tap writes one in the message field; nothing is sent. */
export function ChatStarters({
  channel,
  onPick,
}: {
  channel: ChatChannel;
  onPick: (text: string) => void;
}) {
  const t = useTheme();
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
    >
      {chatVoices[channel].starters.map((text) => (
        <Pressable
          key={text}
          accessibilityRole="button"
          accessibilityHint="Writes this question for you to send"
          onPress={() => onPick(text)}
          hitSlop={{ top: 4, bottom: 4 }}
          style={({ pressed }) => ({
            minHeight: 36,
            justifyContent: "center",
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 18,
            backgroundColor: t.surface,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text style={[textStyle.subheadline, { color: t.ink }]}>{text}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * Where the answer is. The mark breathes only while an agent is really working; a saved message
 * waits still, and says what it waits for.
 */
export function ChatWaiting({
  channel,
  working = false,
  nextCheck,
}: {
  channel: ChatChannel;
  working?: boolean;
  nextCheck?: string | null;
}) {
  const t = useTheme();
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!working || motionIsStill()) return;
    const fade = (toValue: number) =>
      Animated.timing(opacity, {
        toValue,
        duration: 900,
        useNativeDriver: Platform.OS !== "web",
        isInteraction: false,
      });
    const breath = Animated.loop(Animated.sequence([fade(0.4), fade(1)]));
    breath.start();
    return () => {
      breath.stop();
      opacity.setValue(1);
    };
  }, [opacity, working]);
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: "row", alignItems: "center", gap: 9, marginTop: 12 }}
    >
      <Animated.View style={{ opacity }}>
        <ChatMark channel={channel} size={22} />
      </Animated.View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[textStyle.footnote, { fontWeight: "600", color: t.ink }]}>
          {working ? "Working on it…" : "Message saved"}
        </Text>
        {!working && (
          <Text style={[textStyle.footnote, { color: t.secondary }]}>
            {nextCheck ?? "Your agent answers at its next check, or sooner if it’s available."}
          </Text>
        )}
      </View>
    </View>
  );
}

/** Shown while no agent can answer, with the way to add one. */
export function ChatConnect({
  channel,
  href,
  saved = false,
  hint,
  onAskNohmi,
}: {
  channel: ChatChannel;
  href: Href;
  /** A message is already waiting for an agent. */
  saved?: boolean;
  hint?: string | undefined;
  /** The way to nohmi's own chat, from a workspace's. */
  onAskNohmi?: (() => void) | undefined;
}) {
  const t = useTheme();
  const tint = chatTint(t, channel);
  return (
    <View
      style={{
        marginTop: 16,
        padding: 18,
        gap: 14,
        borderRadius: bubble,
        borderCurve: "continuous",
        backgroundColor: t.surface,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={[textStyle.headline, { color: t.ink }]}>Connect your agent</Text>
        <Text style={[textStyle.subheadline, { color: t.secondary }]}>
          {saved ? "Your message is saved. " : ""}Your own Claude or Codex answers here once it’s
          connected.
        </Text>
      </View>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
        {onAskNohmi && (
          <Pressable
            accessibilityRole="button"
            onPress={onAskNohmi}
            style={({ pressed }) => [action, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[textStyle.subheadline, { fontWeight: "600", color: t.ink }]}>
              Ask nohmi
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Connect your agent"
          accessibilityHint={hint}
          onPress={() => router.push(href)}
          style={({ pressed }) => [
            action,
            { backgroundColor: pressed ? withAlpha(tint.fill, 0.8) : tint.fill },
          ]}
        >
          <Text style={[textStyle.subheadline, { fontWeight: "600", color: tint.ink }]}>
            Connect
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
const action = {
  minHeight: touchTarget,
  borderRadius: touchTarget / 2,
  paddingHorizontal: 18,
  alignItems: "center",
  justifyContent: "center",
} as const;
