import { type FinanceDecision, recordFinanceChoice } from "@personal-os/api-client/decisions";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { toast } from "sonner-native";
import { SearchField } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { categoryIcon, categoryLabel } from "../finances/category-presentation";
import { useFinance } from "../finances/data";
import { ReadState } from "../finances/ui";

/**
 * The one way to change a category suggestion before answering: a clear button that opens the
 * category list. Anything else worth saying about the transaction goes to the agent in chat.
 */
export function FinanceChoiceEditor({
  review,
  refresh,
}: {
  review: FinanceDecision;
  refresh: () => Promise<void>;
}) {
  const { api, owner } = useFinance(),
    t = useTheme();
  const accent = workspaceColor(t, "finances");
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [saving, setSaving] = useState(false);
  const close = () => {
    setOpen(false);
    setSearch("");
  };
  const busy = useRef(false);
  const { width } = useWindowDimensions();
  const categories = useQuery({
    queryKey: ["finances", owner, "categories"],
    queryFn: () => api.getFinanceCategories(),
    enabled: open && !!owner,
  });
  const query = search.trim().toLowerCase();
  const matches = (categories.data ?? []).filter((c) =>
    categoryLabel(c.name).toLowerCase().includes(query),
  );
  async function save(category: { id: string; name: string }) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const id = toast.loading("Saving category…");
    try {
      const outcome = await recordFinanceChoice(
        api,
        review,
        { type: "confirm_classification", categoryId: category.id },
        `Use ${category.name}`,
        `category:${category.id}`,
      );
      if (outcome === "applied") {
        toast.success("Category saved", { id });
        close();
      } else
        toast.error(
          outcome === "stale"
            ? "The decision changed. Check the current card."
            : "Couldn’t confirm your change. Try again.",
          { id },
        );
      await refresh();
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose another category"
        accessibilityHint={`Currently ${categoryLabel(review.category)}`}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignSelf: "flex-start",
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          minHeight: 40,
          paddingLeft: 12,
          paddingRight: 14,
          borderRadius: 20,
          backgroundColor: t.canvas,
          borderWidth: 1,
          borderColor: t.line,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Icon name="categoryTags" color={accent} size={18} />
        <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>
          Choose another category
        </Text>
        <View style={{ transform: [{ rotate: "90deg" }] }}>
          <Icon name="chevron" color={t.secondary} size={12} />
        </View>
      </Pressable>
      {open && (
        <Modal
          visible
          transparent
          animationType="fade"
          onRequestClose={() => {
            if (!saving) close();
          }}
        >
          <KeyboardAvoidingView
            accessibilityViewIsModal
            behavior={Platform.OS === "ios" ? "padding" : undefined}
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
                gap: spacing.sm,
                padding: spacing.lg,
                paddingBottom: spacing.xl,
                backgroundColor: t.canvas,
                borderRadius: radius.panel,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Text
                    accessibilityRole="header"
                    style={{ fontSize: 20, fontWeight: "700", color: t.ink }}
                  >
                    Choose a category
                  </Text>
                  <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
                    {review.transaction.merchant}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  disabled={saving}
                  onPress={close}
                  hitSlop={8}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: t.surface,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon name="cancel" color={t.secondary} size={16} />
                </Pressable>
              </View>
              <SearchField
                accessibilityLabel="Search categories"
                placeholder="Search categories"
                // Opening the list starts a search, so typing narrows it at once.
                autoFocus
                value={search}
                onChangeText={setSearch}
              />
              <ReadState query={categories}>
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  keyboardDismissMode="on-drag"
                  style={{ backgroundColor: t.surface, borderRadius: radius.menu }}
                >
                  {matches.length === 0 && categories.data && (
                    <Text style={{ color: t.secondary, padding: spacing.md }}>
                      No matching categories.
                    </Text>
                  )}
                  {matches.map((c, index) => {
                    const current = c.name === review.category;
                    return (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: current, disabled: saving }}
                        key={c.id}
                        disabled={saving}
                        onPress={() => void save(c)}
                        style={({ pressed }) => ({
                          flexDirection: "row",
                          alignItems: "center",
                          gap: spacing.md,
                          minHeight: 48,
                          paddingHorizontal: spacing.md,
                          borderTopWidth: index ? 1 : 0,
                          borderTopColor: t.line,
                          backgroundColor: pressed ? t.canvas : "transparent",
                        })}
                      >
                        <Icon name={categoryIcon(c.name)} color={t.secondary} size={20} />
                        <Text style={{ flex: 1, color: t.ink, fontSize: 16 }}>
                          {categoryLabel(c.name)}
                        </Text>
                        {current && <Icon name="check" color={accent} size={18} />}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </ReadState>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </>
  );
}
