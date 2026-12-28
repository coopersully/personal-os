import type { ManagedMailCandidate, ManagedMailDecision } from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Action, Field } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { SegmentedControl } from "../../components/forms/segmented-control";
import { Modal } from "../../components/modal";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { ReplyFieldPicker } from "./reply-field-picker";

const fieldLabel = (part: ManagedMailCandidate["segments"][number]) =>
  part.label ||
  { text: "Reply text", freeform: "Your reply", date: "Date", time: "Time" }[part.kind];

/**
 * All of a waiting reply: who it goes to, every word, and the agent's other drafts one tap away. A
 * draft with blanks asks for only those until the person wants to change the rest.
 */
export function ReplySheet({
  decision,
  deadline,
  timeZone,
  choices,
  active,
  pending,
  ready,
  dirty,
  outdated,
  choose,
  change,
  adopt,
  readConversation,
  save,
  send,
  close,
  children,
}: {
  decision: ManagedMailDecision;
  deadline: string | null;
  timeZone: string;
  choices: readonly ManagedMailCandidate[];
  active: ManagedMailCandidate;
  pending: boolean;
  ready: boolean;
  dirty: boolean;
  /** Newer mail arrived since these words were written. */
  outdated: boolean;
  choose: (id: string) => void;
  change: (index: number, value: string, freeform?: boolean) => void;
  adopt: () => void;
  readConversation: () => void;
  save: () => void;
  send: () => void;
  close: () => void;
  /** Opens over the sheet, so it has to be inside it. */
  children?: ReactNode;
}) {
  const t = useTheme();
  const [editing, setEditing] = useState(false);
  const blanks = active.segments.some((part) => part.kind !== "text");
  const words = editing || !blanks;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SettingsAccentProvider workspace="mail">
        <SafeAreaView style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader title="Your reply" onClose={close} />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              paddingHorizontal: spacing.page,
              paddingTop: spacing.sm,
              gap: spacing.md,
            }}
          >
            <View style={{ gap: 2 }}>
              <Text style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
                {decision.title}
              </Text>
              <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>
                {decision.recipients.length
                  ? `To ${decision.recipients.join(", ")}`
                  : "No recipient"}
              </Text>
              {!!deadline && (
                <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>{deadline}</Text>
              )}
            </View>
            {outdated && (
              <View>
                <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>
                  New mail changed this decision. Read the conversation again before using your
                  words.
                </Text>
                <Action label="Use my words anyway" onPress={adopt} />
              </View>
            )}
            {choices.length > 1 && (
              <SegmentedControl
                label="Drafts"
                value={active.id}
                options={choices}
                disabled={pending}
                onChange={(id) => {
                  choose(id);
                  setEditing(false);
                }}
              />
            )}
            {blanks && !editing && active.segments.length > 1 && (
              <Text style={{ color: t.ink, fontSize: 17, lineHeight: 24 }}>
                {active.segments
                  .map(
                    (part) => part.value || (part.kind === "text" ? "" : `[${fieldLabel(part)}]`),
                  )
                  .join("")}
              </Text>
            )}
            {active.segments.map((part, index) => {
              if (part.kind === "text" && !words) return null;
              // Each field has a fixed position within this version of the draft.
              const key = `${active.id}-field-${index}`;
              const label = fieldLabel(part);
              if (part.kind === "date" || part.kind === "time")
                return (
                  <View key={key}>
                    <ReplyFieldPicker
                      label={label}
                      mode={part.kind}
                      timeZone={timeZone}
                      value={part.value}
                      onChange={(value) => change(index, value)}
                      disabled={pending}
                    />
                    <Action
                      label="Write instead"
                      disabled={pending}
                      onPress={() => change(index, "", true)}
                    />
                  </View>
                );
              return (
                <View key={key} style={{ marginHorizontal: -spacing.lg }}>
                  <Field
                    compact={false}
                    label={label}
                    multiline
                    placeholder="Type your reply…"
                    editable={!pending}
                    style={{
                      backgroundColor: t.surface,
                      borderRadius: 18,
                      padding: spacing.lg,
                      minHeight: words ? 220 : 60,
                      fontSize: 17,
                      lineHeight: 24,
                    }}
                    value={part.value}
                    onChangeText={(value) => change(index, value)}
                  />
                </View>
              );
            })}
            <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -spacing.md }}>
              {!words && active.segments.length > 1 && (
                <Action
                  label="Edit the words"
                  disabled={pending}
                  onPress={() => setEditing(true)}
                />
              )}
              <Action label="Read the conversation" onPress={readConversation} />
              {dirty && !outdated && (
                <Action label="Save draft" disabled={pending} onPress={save} />
              )}
            </View>
            <FormSaveSpace always />
          </ScrollView>
          <FormSave label="Send" workspace="mail" disabled={pending || !ready} onPress={send} />
          {children}
        </SafeAreaView>
      </SettingsAccentProvider>
    </Modal>
  );
}
