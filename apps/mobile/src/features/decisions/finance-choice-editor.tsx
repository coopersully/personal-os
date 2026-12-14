import { type FinanceDecision, recordFinanceChoice } from "@personal-os/api-client/decisions";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { CardOptions } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";
import { useFinance } from "../finances/data";
import { ReadState } from "../finances/ui";

const notice = actionToast("Save decision");

export function FinanceChoiceEditor({
  review,
  refresh,
  close,
}: {
  review: FinanceDecision;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const { api, owner } = useFinance(),
    t = useTheme();
  const [mode, setMode] = useState<"category" | "note" | null>(null),
    [draft, setDraft] = useState(""),
    [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [categoryId, setCategoryId] = useState(review.proposal.categoryId);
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
    const id = notice.loading("Saving decision…");
    try {
      const outcome = category
        ? await recordFinanceChoice(
            api,
            review,
            { type: "confirm_classification", categoryId: category.id },
            `Use ${category.name}`,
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
        notice.success(category ? "Category saved" : "Note saved", { id });
        close();
        setDraft("");
      } else
        notice.error(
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
  const selected = categories.data?.find((c) => c.id === categoryId);
  return (
    <CardOptions
      title="Edit decision"
      description={review.transaction.merchant}
      close={() => {
        if (!saving) close();
      }}
    >
      {mode === null ? (
        <>
          {(["category", "note"] as const).map((kind) => (
            <Pressable
              accessibilityRole="button"
              key={kind}
              onPress={() => setMode(kind)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: t.ink }}>
                {kind === "category" ? "Choose category" : "Add info"}
              </Text>
            </Pressable>
          ))}
        </>
      ) : mode === "note" ? (
        <>
          <TextInput
            accessibilityLabel="Transaction note"
            placeholder="What should nohmi know?"
            multiline
            maxLength={1000}
            editable={!saving}
            value={draft}
            onChangeText={setDraft}
            style={{ color: t.ink, minHeight: 80 }}
          />
          <Pressable
            accessibilityRole="button"
            disabled={saving || !draft.trim()}
            onPress={() => void save()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: t.information }}>Save note</Text>
          </Pressable>
        </>
      ) : (
        <ReadState query={categories}>
          <Text style={{ color: t.secondary }}>Suggested category · {review.category}</Text>
          {categories.data?.map((c) => (
            <Pressable
              key={c.id}
              accessibilityRole="radio"
              accessibilityLabel={c.name}
              accessibilityState={{ checked: c.id === categoryId }}
              disabled={saving}
              onPress={() => setCategoryId(c.id)}
              style={{
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Text style={{ color: t.ink }}>{c.name}</Text>
              {c.id === categoryId && <Icon name="check" size={18} color={t.information} />}
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            disabled={!selected || saving}
            onPress={() => {
              if (selected) void save(selected);
            }}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: t.information }}>Accept category</Text>
          </Pressable>
        </ReadState>
      )}
    </CardOptions>
  );
}
