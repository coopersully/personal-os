import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { radius, spacing, touchTarget, useTheme, withAlpha } from "../theme";
import { Modal } from "./modal";
import { type Question, takeQuestions } from "./questions";

/** The Mac app's "Are you sure?": see `askOnWeb`. Mounted once, around everything that can ask. */
export function QuestionDialog() {
  const t = useTheme();
  const [waiting, setWaiting] = useState<readonly Question[]>([]);
  useEffect(() => takeQuestions((question) => setWaiting((all) => [...all, question])), []);
  const [question] = waiting;
  if (!question) return null;
  const answer = (accepted: boolean) => {
    setWaiting((all) => all.filter((one) => one !== question));
    question.answer(accepted);
  };
  const button = (label: string, accepted: boolean, fill: string, ink: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => answer(accepted)}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        borderRadius: touchTarget / 2,
        paddingHorizontal: 20,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text style={{ color: ink, fontSize: 16, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => answer(false)}>
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: spacing.lg,
          backgroundColor: "rgba(0,0,0,0.32)",
        }}
      >
        <View
          accessibilityLabel={question.title}
          style={{
            width: "100%",
            maxWidth: 380,
            borderRadius: radius.panel,
            padding: 20,
            gap: spacing.sm,
            backgroundColor: t.canvas,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ color: t.ink, fontSize: 18, lineHeight: 24, fontWeight: "700" }}
          >
            {question.title}
          </Text>
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
            {question.message}
          </Text>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              justifyContent: "flex-end",
              gap: spacing.sm,
              marginTop: spacing.md,
            }}
          >
            {button(question.cancel, false, withAlpha(t.ink, 0.08), t.ink)}
            {question.destructive
              ? button(question.accept, true, t.destructive, t.canvas)
              : button(question.accept, true, t.primary, t.onPrimary)}
          </View>
        </View>
      </View>
    </Modal>
  );
}
