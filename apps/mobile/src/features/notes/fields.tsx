import {
  type NoteField,
  type NoteFieldType,
  type NoteProperties,
  type NoteValue,
  noteFieldTypes,
  noteValueProblem,
} from "@personal-os/domain";
import { useState } from "react";
import { Linking, Pressable, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Dropdown } from "../../components/dropdown";
import { Action, Field, FormBody, Section, SectionNote } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { Icon, type IconName } from "../../components/icons";
import { Modal } from "../../components/modal";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, touchTarget, useTheme, withAlpha } from "../../theme";
import { DateField } from "../tasks/date-field";
import { fieldTypes, newFieldId, valueWords } from "./field-logic";

/** A page's values in the collection it is in. */
export function PageFields({
  fields,
  values,
  onChange,
}: {
  fields: readonly NoteField[];
  values: NoteProperties;
  onChange: (id: string, value: NoteValue | null) => void;
}) {
  if (!fields.length) return null;
  return (
    <View role="group" aria-label="Fields" style={{ marginTop: 14, marginBottom: 6 }}>
      {fields.map((field) => (
        <FieldRow
          key={field.id}
          field={field}
          value={values[field.id]}
          onChange={(value) => onChange(field.id, value)}
        />
      ))}
    </View>
  );
}

function FieldRow({
  field,
  value,
  onChange,
}: {
  field: NoteField;
  value: NoteValue | undefined;
  onChange: (value: NoteValue | null) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 40, gap: 12 }}>
      <View style={{ width: 128, flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Icon name={fieldTypes[field.type].icon} size={16} color={t.secondary} />
        <Text numberOfLines={1} style={{ flex: 1, color: t.secondary, fontSize: 15 }}>
          {field.name}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <FieldValue field={field} value={value} onChange={onChange} />
      </View>
    </View>
  );
}

function FieldValue({
  field,
  value,
  onChange,
}: {
  field: NoteField;
  value: NoteValue | undefined;
  onChange: (value: NoteValue | null) => void;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const words = valueWords(field, value);
  const shown = (
    <Text style={{ color: words ? t.ink : t.secondary, fontSize: 16 }}>{words || "Empty"}</Text>
  );
  switch (field.type) {
    case "checkbox":
      return (
        <View style={{ alignItems: "flex-start" }}>
          <Switch
            accessibilityLabel={field.name}
            value={value === true}
            onValueChange={onChange}
            trackColor={{ true: t.notes }}
          />
        </View>
      );
    case "select":
    case "multi_select": {
      const many = field.type === "multi_select";
      const chosen = Array.isArray(value) ? value : value ? [value] : [];
      const options = field.options ?? [];
      return (
        <Dropdown
          label={`${field.name}, ${words || "empty"}`}
          menuLabel={field.name}
          disabled={!options.length}
          groups={[
            {
              id: "options",
              items: options.map(({ id, name }) => {
                const selected = chosen.includes(id);
                return {
                  id,
                  label: name,
                  choice: many ? ("checkbox" as const) : ("radio" as const),
                  selected,
                  stays: many,
                  onPress: () => {
                    if (!many) return onChange(selected ? null : id);
                    const next = selected
                      ? chosen.filter((one) => one !== id)
                      : [...chosen.map(String), id];
                    onChange(next.length ? next.map(String) : null);
                  },
                };
              }),
            },
          ]}
          style={{ minHeight: 40, justifyContent: "center" }}
        >
          {shown}
        </Dropdown>
      );
    }
    case "date":
      return open ? (
        <DateField
          label={field.name}
          dateOnly
          open
          value={typeof value === "string" ? value : null}
          onChange={onChange}
          onClose={() => setOpen(false)}
        />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${field.name}, ${words || "empty"}`}
          onPress={() => setOpen(true)}
          style={{ minHeight: 40, justifyContent: "center" }}
        >
          {shown}
        </Pressable>
      );
    default:
      return <WordsValue field={field} value={value} onChange={onChange} />;
  }
}

/** Words, a number or a link: kept once the person leaves the field. */
function WordsValue({
  field,
  value,
  onChange,
}: {
  field: NoteField;
  value: NoteValue | undefined;
  onChange: (value: NoteValue | null) => void;
}) {
  const t = useTheme();
  const saved = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const keep = () => {
    if (draft === null || draft.trim() === saved) return setDraft(null);
    const text = draft.trim();
    if (!text) onChange(null);
    else {
      const next =
        field.type === "number"
          ? Number(text.replace(/,/g, ""))
          : field.type === "url" && !/^[a-z]+:/i.test(text)
            ? `https://${text}`
            : text;
      const wrong = noteValueProblem(field, next);
      if (wrong) return setProblem(wrong);
      onChange(next);
    }
    setProblem(null);
    setDraft(null);
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
      <TextInput
        accessibilityLabel={field.name}
        value={draft ?? saved}
        placeholder="Empty"
        placeholderTextColor={t.secondary}
        maxLength={2000}
        keyboardType={
          field.type === "number"
            ? "numbers-and-punctuation"
            : field.type === "url"
              ? "url"
              : "default"
        }
        {...(field.type === "url" && { autoCapitalize: "none", autoCorrect: false })}
        returnKeyType="done"
        onChangeText={(text) => {
          setDraft(text);
          setProblem(null);
        }}
        onBlur={keep}
        onSubmitEditing={keep}
        style={{ flex: 1, minWidth: 0, minHeight: 40, padding: 0, color: t.ink, fontSize: 16 }}
      />
      {field.type === "url" && !!saved && draft === null && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open ${field.name}`}
          onPress={() => void Linking.openURL(saved).catch(() => {})}
          style={{ width: touchTarget, height: 40, alignItems: "center", justifyContent: "center" }}
        >
          <Icon name="link" size={18} color={t.information} />
        </Pressable>
      )}
      {problem && (
        <Text
          accessibilityRole="alert"
          style={{ width: "100%", color: t.destructive, fontSize: 13 }}
        >
          {problem}
        </Text>
      )}
    </View>
  );
}

/** What a collection keeps about each page in it. */
export function FieldsSheet({
  fields,
  onSave,
  onClose,
}: {
  fields: readonly NoteField[];
  onSave: (fields: NoteField[]) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState<NoteField[]>([...fields]);
  const [saving, setSaving] = useState(false);
  const change = (id: string, patch: Partial<NoteField>) =>
    setDraft((now) => now.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  const save = async () => {
    setSaving(true);
    // A field nobody named is called what it holds, and a choice nobody named is not one.
    const kept = await onSave(
      draft.map(({ options, ...field }) => ({
        ...field,
        name: field.name.trim() || fieldTypes[field.type].label,
        ...(options && {
          options: options.flatMap(({ id, name }) =>
            name.trim() ? [{ id, name: name.trim() }] : [],
          ),
        }),
      })),
    );
    setSaving(false);
    if (kept) onClose();
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Fields" label="Cancel" disabled={saving} onClose={onClose} />
        <SettingsAccentProvider workspace="notes">
          <FormBody>
            {!draft.length && (
              <SectionNote>
                A field is one thing every page here has, such as a date, a status or a link.
              </SectionNote>
            )}
            {draft.map((field) => (
              <Section key={field.id}>
                <Field
                  label="Name"
                  value={field.name}
                  maxLength={60}
                  autoFocus={!field.name}
                  onChangeText={(name) => change(field.id, { name })}
                />
                <TypeRow
                  type={field.type}
                  onChange={(type) =>
                    change(field.id, {
                      type,
                      ...(isChoice(type) ? { options: field.options ?? [] } : {}),
                    })
                  }
                />
                {isChoice(field.type) && (
                  <Choices
                    options={field.options ?? []}
                    onChange={(options) => change(field.id, { options })}
                  />
                )}
                <Action
                  label="Remove field"
                  accessibilityLabel={`Remove ${field.name || "field"}`}
                  destructive
                  onPress={() => setDraft((now) => now.filter(({ id }) => id !== field.id))}
                />
              </Section>
            ))}
            <Action
              label="Add field"
              onPress={() =>
                setDraft((now) => [...now, { id: newFieldId(), name: "", type: "text" as const }])
              }
            />
            <View style={{ height: 80 }} />
          </FormBody>
        </SettingsAccentProvider>
        <FormSaveSpace />
        <FormSave label="Done" workspace="notes" disabled={saving} onPress={() => void save()} />
      </SafeAreaView>
    </Modal>
  );
}
const isChoice = (type: NoteFieldType) => type === "select" || type === "multi_select";

function TypeRow({
  type,
  onChange,
}: {
  type: NoteFieldType;
  onChange: (type: NoteFieldType) => void;
}) {
  const t = useTheme();
  return (
    <Dropdown
      label={`Type, ${fieldTypes[type].label}`}
      menuLabel="Type"
      groups={[
        {
          id: "types",
          items: noteFieldTypes.map((one) => ({
            id: one,
            label: fieldTypes[one].label,
            icon: fieldTypes[one].icon as IconName,
            choice: "radio",
            selected: one === type,
            onPress: () => onChange(one),
          })),
        },
      ]}
      style={{
        minHeight: touchTarget,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: spacing.lg,
      }}
    >
      <Text style={{ color: t.ink, fontSize: 16 }}>Type</Text>
      <Text style={{ color: t.secondary, fontSize: 16 }}>{fieldTypes[type].label}</Text>
    </Dropdown>
  );
}

function Choices({
  options,
  onChange,
}: {
  options: { id: string; name: string }[];
  onChange: (options: { id: string; name: string }[]) => void;
}) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      {options.map((option) => (
        <View key={option.id} style={{ flexDirection: "row", alignItems: "center" }}>
          <TextInput
            accessibilityLabel="Choice"
            value={option.name}
            maxLength={60}
            autoFocus={!option.name}
            placeholder="Choice"
            placeholderTextColor={withAlpha(t.ink, 0.4)}
            onChangeText={(name) =>
              onChange(options.map((one) => (one.id === option.id ? { ...one, name } : one)))
            }
            style={{ flex: 1, minHeight: touchTarget, color: t.ink, fontSize: 16, padding: 0 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${option.name || "choice"}`}
            onPress={() => onChange(options.filter(({ id }) => id !== option.id))}
            style={{
              width: 40,
              height: touchTarget,
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            <Icon name="cancel" size={16} color={t.secondary} />
          </Pressable>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={() => onChange([...options, { id: newFieldId(), name: "" }])}
        style={{ minHeight: touchTarget, justifyContent: "center" }}
      >
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>Add choice</Text>
      </Pressable>
    </View>
  );
}
