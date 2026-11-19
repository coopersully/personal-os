import {
  type FinanceGroupIcon,
  financeGroupIcon,
  financeGroupIconSchema,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { toast } from "sonner-native";
import { FormSave } from "../../components/forms/form-save";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";
import { errorMessage } from "../tasks/data";
import { Action, confirm } from "../tasks/ui";
import { categoryIcon, categoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead } from "./data";
import { ReadState } from "./ui";

export function useCategoryAppearance() {
  const query = useFinanceRead(["settings"], (api) => api.getWorkspaceSettings("finances"));
  const appearance = (category: string) => {
    const saved = query.data?.preferences.financeCategoryAppearance?.find(
      (entry) => entry.category === category,
    );
    return {
      name: saved?.name ?? categoryLabel(category),
      icon: categoryIcon(category, saved?.icon),
    };
  };
  return { query, appearance };
}

/** Presentation changes preserve category identity and all historical transaction matching. */
export function CategoryAppearanceEditor({
  category,
  mode,
  onClose,
}: {
  category: string;
  mode: "name" | "icon";
  onClose: () => void;
}) {
  const { api, owner } = useFinance();
  const { query } = useCategoryAppearance();
  const client = useQueryClient();
  const t = useTheme();
  const [name, setName] = useState<string>();
  const [icon, setIcon] = useState<FinanceGroupIcon>();
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const [snapshot, setSnapshot] = useState(query.data);
  const active = useRef(true);
  const currentOwner = useRef(owner);
  currentOwner.current = owner;
  useEffect(() => {
    if (!snapshot && query.data) setSnapshot(query.data);
  }, [snapshot, query.data]);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const existing = snapshot?.preferences.financeCategoryAppearance?.find(
    (entry) => entry.category === category,
  );
  const selectedIcon = icon ?? existing?.icon ?? financeGroupIcon(category);
  const valid =
    mode === "name"
      ? !!name?.trim() && name.trim() !== (existing?.name ?? category)
      : !!icon && icon !== existing?.icon;
  const close = () => {
    if (pending) return;
    if (name !== undefined || icon !== undefined)
      confirm("Discard changes?", "Your unsaved category changes will be lost.", onClose, true);
    else onClose();
  };
  async function save() {
    if (!snapshot || !valid || lock.current) return;
    lock.current = true;
    setPending(true);
    const id = toast.loading("Saving category…");
    try {
      const entries = snapshot.preferences.financeCategoryAppearance ?? [];
      const result = await api.updateWorkspaceSettings("finances", {
        expectedRevision: snapshot.revision,
        preferences: {
          financeCategoryAppearance: [
            ...entries.filter((entry) => entry.category !== category),
            { ...existing, category, ...(mode === "name" ? { name: name?.trim() } : { icon }) },
          ],
        },
      });
      if (!active.current || currentOwner.current !== owner) {
        toast.dismiss(id);
        return;
      }
      client.setQueryData(["finances", owner, "settings"], result);
      toast.success("Category updated", { id });
      onClose();
    } catch (error) {
      if (active.current && currentOwner.current === owner)
        toast.error(errorMessage(error), { id });
      else toast.dismiss(id);
      void client.invalidateQueries({ queryKey: ["finances", owner, "settings"] });
    } finally {
      lock.current = false;
      if (active.current) setPending(false);
    }
  }
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: t.canvas, padding: spacing.page, gap: spacing.lg }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Action
            label={name !== undefined || icon !== undefined ? "Cancel" : "Close"}
            disabled={pending}
            onPress={close}
          />
        </View>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
          {mode === "name" ? "Rename category" : "Change icon"}
        </Text>
        <ReadState query={query}>
          {mode === "name" ? (
            <TextInput
              accessibilityLabel="Category name"
              autoFocus
              maxLength={120}
              value={name ?? existing?.name ?? category}
              onChangeText={setName}
              editable={!pending}
              style={{ color: t.ink, fontSize: 18, padding: spacing.lg }}
            />
          ) : (
            <ScrollView contentContainerStyle={{ paddingBottom: 100 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
                {financeGroupIconSchema.options.map((value) => (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={`${value} icon`}
                    accessibilityState={{
                      checked: selectedIcon === value,
                      disabled: pending,
                    }}
                    disabled={pending}
                    onPress={() => setIcon(value)}
                    style={{
                      width: "28%",
                      minHeight: 72,
                      alignItems: "center",
                      justifyContent: "center",
                      gap: spacing.sm,
                      backgroundColor: selectedIcon === value ? t.line : t.surface,
                      borderRadius: radius.menu,
                    }}
                  >
                    <Icon name={categoryIcon(category, value)} color={t.ink} size={28} />
                    <Text style={{ color: t.ink }}>
                      {value.charAt(0).toUpperCase() + value.slice(1)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
          )}
        </ReadState>
        <FormSave
          workspace="finances"
          label="Save category"
          disabled={pending || !valid || !snapshot}
          onPress={() => void save()}
        />
      </SafeAreaView>
    </Modal>
  );
}
