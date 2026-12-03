import type {
  MailAddress,
  MailDraft,
  MailMessage,
  MailSetupAccount,
  MailThreadSummary,
} from "@personal-os/domain";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ActionSheetIOS,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { GlassButton } from "../../components/glass-button";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { spacing, useTheme, workspaceColor } from "../../theme";
import {
  type DraftForm,
  MAIL_SUBJECT_LIMIT,
  parseRecipients,
  recipientCompletion,
  recipientText,
  sendProblem,
} from "./draft-logic";

type Props = {
  title: string;
  form: DraftForm;
  edit: (change: Partial<DraftForm>) => void;
  from: string;
  accounts: MailSetupAccount[];
  owner?: string;
  pending: boolean;
  close: () => void;
  save: () => void;
  review: () => void;
  discard?: () => void;
};

export function CompactComposer({
  title,
  form,
  edit,
  from,
  accounts,
  owner,
  pending,
  close,
  save,
  review,
  discard,
}: Props) {
  const t = useTheme();
  const client = useQueryClient();
  const [ccOpen, setCcOpen] = useState(Boolean(form.cc));
  const [focused, setFocused] = useState<"to" | "cc" | null>(null);
  const reviewDisabled = pending || sendProblem(form) !== null;
  const options = discard ? ["Save draft", "Discard draft", "Cancel"] : ["Save draft", "Cancel"];
  const more = () =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options,
        cancelButtonIndex: options.length - 1,
        destructiveButtonIndex: discard ? 1 : undefined,
      },
      (index) => {
        if (index === 0) save();
        else if (index === 1) discard?.();
      },
    );

  const completion = recipientCompletion(focused ? form[focused] : "");
  const term = completion.term.toLowerCase();
  const matches = new Map<string, MailAddress>();
  if (owner && focused && term) {
    const already = parseRecipients(completion.prefix).recipients.map(({ address }) =>
      address.toLowerCase(),
    );
    const add = (contact: MailAddress) => {
      const address = contact.address.toLowerCase();
      if (already.includes(address) || matches.has(address) || matches.size >= 5) return;
      if (address.includes(term) || contact.name?.toLowerCase().includes(term))
        matches.set(address, contact);
    };
    const threadIds = new Set<string>();
    for (const [, data] of client.getQueriesData<InfiniteData<MailThreadSummary[]>>({
      queryKey: ["mail", owner, "summaries"],
    })) {
      for (const page of data?.pages ?? [])
        for (const thread of page) {
          if (thread.accountId === form.accountId) {
            threadIds.add(thread.id);
            add(thread.from);
          }
        }
    }
    if (form.threadId) threadIds.add(form.threadId);
    for (const [key, messages] of client.getQueriesData<MailMessage[]>({
      queryKey: ["mail", owner, "messages"],
    })) {
      if (!threadIds.has(String(key[3]))) continue;
      for (const message of messages ?? [])
        [message.from, ...message.replyTo, ...message.to, ...message.cc].forEach(add);
    }
    for (const draft of client.getQueryData<MailDraft[]>(["mail", owner, "drafts"]) ?? []) {
      if (draft.accountId === form.accountId) [...draft.to, ...draft.cc].forEach(add);
    }
  }
  const row = {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  } as const;
  const label = { color: t.secondary, fontSize: 16, minWidth: 46 };
  const input = { flex: 1, color: t.ink, fontSize: 17, paddingVertical: spacing.md };
  const recipient = (key: "to" | "cc", name: string) => (
    <>
      <View style={row}>
        <Text style={label}>{name}</Text>
        <TextInput
          accessibilityLabel={name}
          style={input}
          value={form[key]}
          editable={!pending}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          onFocus={() => setFocused(key)}
          onBlur={() => setFocused(null)}
          onChangeText={(value) => edit({ [key]: value })}
        />
        {key === "to" && !ccOpen && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add Cc"
            disabled={pending}
            onPress={() => setCcOpen(true)}
            style={{
              minWidth: 44,
              minHeight: 44,
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: t.secondary, fontSize: 15 }}>Cc</Text>
          </Pressable>
        )}
      </View>
      {focused === key &&
        Array.from(matches.values(), (contact) => (
          <Pressable
            key={contact.address}
            accessibilityRole="button"
            accessibilityLabel={recipientText([contact])}
            disabled={pending}
            onPress={() => edit({ [key]: `${completion.prefix}${recipientText([contact])}, ` })}
            style={{
              minHeight: 54,
              gap: 2,
              justifyContent: "center",
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: t.line,
            }}
          >
            {contact.name && (
              <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{contact.name}</Text>
            )}
            <Text style={{ color: contact.name ? t.secondary : t.ink, fontSize: 15 }}>
              {contact.address}
            </Text>
          </Pressable>
        ))}
    </>
  );
  const fromRow = (
    <>
      <Text style={label}>From</Text>
      <Text numberOfLines={1} style={{ ...input, paddingVertical: 0 }}>
        {from}
      </Text>
    </>
  );
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          paddingHorizontal: spacing.page,
          paddingVertical: spacing.sm,
        }}
      >
        <GlassButton label="Cancel" icon="cancel" disabled={pending} onPress={close} />
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{ flex: 1, color: t.ink, fontSize: 17, fontWeight: "600", marginLeft: spacing.xs }}
        >
          {title}
        </Text>
        <GlassSurface
          colorScheme={t.dark ? "dark" : "light"}
          style={{
            borderRadius: 22,
            overflow: "hidden",
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="More"
            disabled={pending}
            onPress={more}
            style={({ pressed }) => ({
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: spacing.lg,
              opacity: pending ? 0.5 : pressed ? 0.6 : 1,
            })}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              style={{ fontSize: 17, fontWeight: "500", color: t.ink }}
            >
              More
            </Text>
          </Pressable>
          <View
            style={{
              height: 20,
              width: StyleSheet.hairlineWidth,
              backgroundColor: t.secondary,
              opacity: 0.4,
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Review and send"
            accessibilityState={{ disabled: reviewDisabled }}
            disabled={reviewDisabled}
            onPress={review}
            style={({ pressed }) => ({
              minHeight: 44,
              minWidth: 48,
              alignItems: "center",
              justifyContent: "center",
              opacity: reviewDisabled ? 0.45 : pressed ? 0.6 : 1,
            })}
          >
            <Icon
              name="send"
              size={23}
              color={reviewDisabled ? t.secondary : workspaceColor(t, "mail")}
            />
          </Pressable>
        </GlassSurface>
      </View>
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: spacing.page }}
      >
        {recipient("to", "To")}
        {ccOpen && recipient("cc", "Cc")}
        {accounts.length > 1 && !form.threadId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`From, ${from}`}
            disabled={pending}
            style={row}
            onPress={() =>
              ActionSheetIOS.showActionSheetWithOptions(
                {
                  options: [...accounts.map((a) => a.email ?? a.label), "Cancel"],
                  cancelButtonIndex: accounts.length,
                },
                (i) => {
                  if (accounts[i]) edit({ accountId: accounts[i].accountId });
                },
              )
            }
          >
            {fromRow}
            <Icon name="chevron" color={t.secondary} size={16} />
          </Pressable>
        ) : (
          <View style={row}>{fromRow}</View>
        )}
        <View style={row}>
          <Text style={label}>Subject</Text>
          <TextInput
            accessibilityLabel="Subject"
            style={input}
            editable={!pending}
            value={form.subject}
            maxLength={MAIL_SUBJECT_LIMIT}
            onChangeText={(subject) => edit({ subject })}
          />
        </View>
        <TextInput
          accessibilityLabel="Message"
          placeholder="Compose email"
          placeholderTextColor={t.secondary}
          multiline
          scrollEnabled={false}
          textAlignVertical="top"
          editable={!pending}
          style={{ ...input, minHeight: 200, paddingTop: spacing.lg, lineHeight: 24 }}
          value={form.body}
          onChangeText={(body) => edit({ body })}
        />
      </ScrollView>
    </>
  );
}
