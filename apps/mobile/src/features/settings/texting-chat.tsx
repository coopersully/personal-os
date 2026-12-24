import { type Href, router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, FlatList, Linking, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast } from "../../components/action-toast";
import { editorActionsOptions } from "../../components/editor-header";
import { Icon } from "../../components/icons";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { pageSide } from "../tasks/page-parts";
import { useSettingsResource } from "./data";
import { LoadState, PageNote, PhonePage } from "./phone-page";
import { TextingSettingsScreen } from "./texting";

/** iOS opens Messages with the words already in place; the person sends them there. */
export const messagesUrl = (number: string, body: string) =>
  `sms:${number}${body.trim() ? `&body=${encodeURIComponent(body.trim())}` : ""}`;

/** Texting on iPhone: the conversation once a phone is connected, and its setup until then. */
export function PhoneTextingScreen() {
  const { state, session } = useAuth();
  return state.user ? <Texting key={`${state.user.id}:${session.epoch()}`} /> : null;
}

function Texting() {
  const connection = useSettingsResource("texting", (api) => api.getTextingConnection());
  const number = connection.data?.senderPhoneNumber;
  if (!connection.data)
    return (
      <PhonePage>
        <Stack.Screen options={{ title: "nohmi" }} />
        <LoadState query={connection} label="Loading texts" />
      </PhonePage>
    );
  return connection.data.state === "active" && number ? (
    <Conversation number={number} />
  ) : (
    <TextingSettingsScreen />
  );
}

function Conversation({ number }: { number: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState("");
  const texts = useSettingsResource("texting-conversation", (api) =>
    api.getTextConversation(Intl.DateTimeFormat().resolvedOptions().timeZone, { limit: 100 }),
  );
  const { refetch } = texts;
  useEffect(() => {
    // Coming back from Messages is when a new text is most likely to be there.
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active") void refetch();
    });
    return () => listener.remove();
  }, [refetch]);
  const messages = [...(texts.data?.messages ?? [])].sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
  );
  const compose = () =>
    void Linking.openURL(messagesUrl(number, draft))
      .then(() => setDraft(""))
      .catch(() => actionToast("Couldn’t open Messages").error(`You can text nohmi at ${number}.`));
  return (
    <KeyboardAvoidingPage style={{ flex: 1, backgroundColor: t.canvas }}>
      <Stack.Screen
        options={{
          title: "nohmi",
          ...editorActionsOptions(
            "More",
            [
              {
                id: "setup",
                label: "Phone and consent",
                icon: "phone",
                onPress: () => router.push("/settings/texting-setup" as Href),
              },
              {
                id: "policy",
                label: "When nohmi may text",
                icon: "clock",
                onPress: () => router.push("/settings/notifications/global"),
              },
            ],
            t,
          ),
        }}
      />
      {!texts.data ? (
        <View style={{ flex: 1, paddingHorizontal: pageSide }}>
          <LoadState query={texts} label="Loading texts" />
        </View>
      ) : !messages.length ? (
        <View style={{ flex: 1, paddingHorizontal: pageSide, paddingTop: 8 }}>
          <PageNote text="No texts yet. Say hello, or ask how your week looks." />
        </View>
      ) : (
        <FlatList
          inverted
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          // Few texts start at the top of the page, as a new conversation does.
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "flex-end",
            gap: 12,
            paddingHorizontal: pageSide,
            paddingVertical: 8,
          }}
          data={messages}
          keyExtractor={({ id }) => id}
          renderItem={({ item }) => <Bubble text={item.text} mine={item.senderKind === "human"} />}
        />
      )}
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          minHeight: 48,
          borderRadius: 24,
          marginHorizontal: pageSide,
          marginTop: 8,
          marginBottom: Math.max(insets.bottom, 16),
          paddingLeft: 16,
          paddingRight: 6,
          paddingVertical: 6,
          backgroundColor: t.surface,
        }}
      >
        <TextInput
          accessibilityLabel="Text message"
          placeholder="Text message"
          placeholderTextColor={t.secondary}
          value={draft}
          onChangeText={setDraft}
          multiline
          maxLength={1600}
          maxFontSizeMultiplier={1.6}
          style={{
            flex: 1,
            minHeight: 36,
            maxHeight: 120,
            color: t.ink,
            fontSize: 16,
            paddingTop: 8,
            paddingBottom: 8,
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open in Messages"
          accessibilityHint="Your text is filled in. Send it from Messages."
          hitSlop={4}
          onPress={compose}
          style={({ pressed }) => ({
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: t.finances,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Icon name="arrowUp" size={20} color={t.white} />
        </Pressable>
      </View>
    </KeyboardAvoidingPage>
  );
}

function Bubble({ text, mine }: { text: string; mine: boolean }) {
  const t = useTheme();
  return (
    <View
      style={{
        maxWidth: "84%",
        alignSelf: mine ? "flex-end" : "flex-start",
        borderRadius: 20,
        borderCurve: "continuous",
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: mine ? t.primary : t.surface,
      }}
    >
      <Text
        selectable
        accessibilityLabel={`${mine ? "You" : "nohmi"}: ${text}`}
        style={{ color: mine ? t.onPrimary : t.ink, fontSize: 15, lineHeight: 20 }}
      >
        {text}
      </Text>
    </View>
  );
}
