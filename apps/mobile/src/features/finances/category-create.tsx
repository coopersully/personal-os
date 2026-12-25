import type { FinanceCategory } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Actions } from "../../components/forms/form-rows";
import { hasPictures } from "../../components/picture-screen";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useTheme } from "../../theme";
import { useRecordLook } from "../appearance/data";
import { LookRow } from "../appearance/look-editor";
import { categoryLabel } from "./category-presentation";
import { useFinance } from "./data";
import { confirmedRejection } from "./mutations";
import { NewCategory } from "./new-category";
import { FinanceRow } from "./ui";

/**
 * Adds a category beside the picker that needed it. The server finds or creates by name, so
 * repeating an unconfirmed add never duplicates a category.
 */
export function CategoryCreate({
  categories,
  disabled = false,
  onCreated,
}: {
  /** The loaded categories; a name already among them is selected instead of written again. */
  categories: readonly FinanceCategory[];
  disabled?: boolean;
  onCreated: (category: FinanceCategory) => void;
}) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [name, setName] = useState<string | null>(null);
  const look = useRecordLook("finance_category", undefined);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const trimmed = name?.trim() ?? "";

  async function add() {
    if (!owner || busy.current || !trimmed) return;
    // Compared as displayed: a second category that reads the same is a duplicate to a person.
    const existing = categories.find(
      (item) => categoryLabel(item.name).trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      actionToast(`“${categoryLabel(existing.name)}” already exists. It is now selected.`).info();
      setName(null);
      onCreated(existing);
      return;
    }
    busy.current = true;
    setPending(true);
    const id = actionToast("Adding category…").loading();
    try {
      const category = await api.createFinanceCategory({ name: trimmed });
      if (active.current !== owner) return void dismissToast(id);
      await look.saveFor(category.id);
      client.setQueryData<FinanceCategory[]>(["finances", owner, "categories"], (rows) =>
        rows && !rows.some((item) => item.id === category.id) ? [...rows, category] : rows,
      );
      void client.invalidateQueries({ queryKey: ["finances", owner, "categories"] });
      actionToast(`Category “${categoryLabel(category.name)}” added`).success({ id });
      setName(null);
      onCreated(category);
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      actionToast(
        confirmedRejection(error)
          ? "Couldn’t add this category. Check the name and try again."
          : "Couldn’t confirm the category was added. Adding it again will not create a duplicate.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }

  if (hasPictures)
    return (
      <>
        <FinanceRow
          centered
          title="New category"
          icon="add"
          onPress={disabled ? undefined : () => setName("")}
        />
        {name !== null && (
          <NewCategory
            categories={categories}
            onCreated={onCreated}
            onClose={() => setName(null)}
          />
        )}
      </>
    );
  if (name === null)
    return (
      <FinanceRow
        centered
        title="New category"
        icon="add"
        onPress={disabled ? undefined : () => setName("")}
      />
    );
  return (
    <SettingsAccentProvider workspace="finances">
      {/* The keyboard covers whatever is under the name, so Cancel and Add sit beside it, and
          above it when large text leaves no room. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap-reverse", alignItems: "center" }}>
        <TextInput
          accessibilityLabel="New category name"
          autoFocus
          editable={!pending}
          maxLength={80}
          value={name}
          onChangeText={setName}
          placeholder="Pet care"
          placeholderTextColor={t.secondary}
          returnKeyType="done"
          onSubmitEditing={() => void add()}
          style={{
            color: t.ink,
            fontSize: 17,
            minHeight: 44,
            padding: 0,
            flexGrow: 1,
            flexBasis: 120,
          }}
        />
        <Actions inset={false}>
          <Action
            label="Cancel"
            accessibilityLabel="Cancel new category"
            disabled={pending}
            onPress={() => setName(null)}
          />
          <Action
            label="Add"
            accessibilityLabel="Add category"
            disabled={pending || !trimmed}
            onPress={() => void add()}
          />
        </Actions>
      </View>
      <LookRow
        record={look}
        name={name}
        fallback="categoryTags"
        describe="Food, toys and the vet."
        disabled={pending}
      />
    </SettingsAccentProvider>
  );
}
