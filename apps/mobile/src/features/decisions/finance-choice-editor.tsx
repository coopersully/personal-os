import { type FinanceDecision, recordFinanceChoice } from "@personal-os/api-client/decisions";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { useTheme } from "../../theme";
import { categoryLabel } from "../finances/category-presentation";
import { useFinance } from "../finances/data";
import { ReadState } from "../finances/ui";

export function FinanceChoiceEditor({
  review,
  refresh,
}: {
  review: FinanceDecision;
  refresh: () => Promise<void>;
}) {
  const { api, owner } = useFinance(),
    t = useTheme();
  const [mode, setMode] = useState<"category" | "note" | null>(null),
    [draft, setDraft] = useState(""),
    [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const { width } = useWindowDimensions();
  const categories = useQuery({
    queryKey: ["finances", owner, "categories"],
    queryFn: () => api.getFinanceCategories(),
    enabled: mode === "category" && !!owner,
  });
  async function save(category?: { id: string; name: string }) {
    const note = draft.trim();
    if (busy.current || (!category && !note)) return;
    busy.current = true;
    setSaving(true);
    const id = actionToast("Saving decision…").loading();
    try {
      const outcome = category
        ? await recordFinanceChoice(
            api,
            review,
            { type: "confirm_classification", categoryId: category.id },
            `Use ${categoryLabel(category.name)}`,
            `category:${category.id}`,
          )
        : await recordFinanceChoice(
            api,
            review,
            { type: "clarify", clarification: note },
            note,
            "note",
          );
      if (outcome === "applied") {
        actionToast(category ? "Category saved" : "Note saved").success({ id });
        setMode(null);
        setDraft("");
      } else
        actionToast(
          outcome === "stale"
            ? "The decision changed. Check the current card."
            : "Couldn’t confirm your change. Try again.",
        ).error({ id });
      await refresh();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {(["category", "note"] as const).map((k) => (
          <Pressable
            key={k}
            accessibilityRole="button"
            onPress={() => setMode(k)}
            style={{ minHeight: 40, justifyContent: "center" }}
          >
            <Text style={{ color: t.secondary }}>
              {k === "category" ? "Choose category" : "Add info"}
            </Text>
          </Pressable>
        ))}
      </View>
      {mode && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!saving) setMode(null);
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            accessibilityViewIsModal
            style={{
              flex: 1,
              backgroundColor: "rgba(0,0,0,.45)",
              justifyContent: width >= 720 ? "center" : "flex-end",
              alignItems: "center",
              padding: width >= 720 ? 24 : 0,
            }}
          >
            <View
              style={{
                width: "100%",
                maxWidth: 520,
                maxHeight: "82%",
                gap: 12,
                padding: 20,
                backgroundColor: t.canvas,
                borderRadius: 16,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text
                  accessibilityRole="header"
                  style={{ fontSize: 20, fontWeight: "600", color: t.ink }}
                >
                  {mode === "category" ? "Choose category" : "Add info"}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  disabled={saving}
                  onPress={() => setMode(null)}
                  style={{ padding: 10 }}
                >
                  <Icon name="cancel" color={t.secondary} />
                </Pressable>
              </View>
              <Text style={{ color: t.secondary }}>{review.transaction.merchant}</Text>
              {mode === "category" ? (
                <ReadState query={categories}>
                  <ScrollView keyboardShouldPersistTaps="handled">
                    {categories.data?.map((c) => (
                      <Pressable
                        accessibilityRole="button"
                        key={c.id}
                        disabled={saving}
                        onPress={() => void save(c)}
                        style={{ minHeight: 44, justifyContent: "center" }}
                      >
                        <Text style={{ color: t.ink }}>{categoryLabel(c.name)}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </ReadState>
              ) : (
                <>
                  <TextInput
                    accessibilityLabel="Transaction note"
                    placeholder="What should nohmi know?"
                    multiline
                    maxLength={1000}
                    value={draft}
                    onChangeText={setDraft}
                    style={{
                      color: t.ink,
                      minHeight: 80,
                      padding: 12,
                      backgroundColor: t.surface,
                      borderRadius: 8,
                    }}
                  />
                  <Text style={{ color: t.secondary }}>Your note stays with the open review.</Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={saving || !draft.trim()}
                    onPress={() => void save()}
                    style={{ minHeight: 44, justifyContent: "center" }}
                  >
                    <Text style={{ color: t.ink, fontWeight: "600" }}>Save note</Text>
                  </Pressable>
                </>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </>
  );
}
