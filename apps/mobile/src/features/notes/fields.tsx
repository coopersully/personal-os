import {
  type NoteField,
  type NoteFieldType,
  type NoteProperties,
  type NoteValue,
  noteChoiceProblem,
  noteFieldTypes,
  noteValueProblem,
} from "@personal-os/domain";
import { useRef, useState } from "react";
import { Linking, Pressable, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { actionToast, type ToastId } from "../../components/action-toast";
import { Dropdown } from "../../components/dropdown";
import { Action, Field, FormBody, Section, SectionNote } from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { Icon, type IconName } from "../../components/icons";
import { Modal } from "../../components/modal";
import { RowPressable } from "../../components/row-pressable";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { useSwitchColors } from "../../components/switch-colors";
import { spacing, touchTarget, useTheme, withAlpha } from "../../theme";
import { DateField } from "../tasks/date-field";
import { confirm } from "../tasks/ui";
import { DatePick } from "./date-pick";
import { fieldTypes, labeledChoices, newFieldId, valueWords } from "./field-logic";

type Change = (value: NoteValue | null) => Promise<boolean>;

/** Shows a choice at once and sends one at a time, so quick taps build on each other. */
function useSentValue(value: NoteValue | undefined, onChange: Change) {
  const [mine, setMine] = useState<{ value: NoteValue | null } | null>(null);
  const latest = useRef(mine);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const show = (next: typeof mine) => {
    latest.current = next;
    setMine(next);
  };
  return {
    value: mine ? (mine.value ?? undefined) : value,
    read: () => (latest.current ? (latest.current.value ?? undefined) : value),
    send: async (next: NoteValue | null) => {
      const made = { value: next };
      show(made);
      const sent = queue.current.then(() => onChange(next));
      queue.current = sent;
      const kept = await sent;
      if (latest.current === made) show(null);
      return kept;
    },
  };
}

/** A page's values in the collection it is in. */
export function PageFields({
  fields,
  values,
  onChange,
}: {
  fields: readonly NoteField[];
  values: NoteProperties;
  /** Resolves to whether it was saved. */
  onChange: (id: string, value: NoteValue | null) => Promise<boolean>;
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
  onChange: Change;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: touchTarget, gap: 12 }}>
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

export function FieldValue({
  field,
  value: saved,
  label = field.name,
  empty = "Empty",
  line = false,
  onChange,
}: {
  field: NoteField;
  value: NoteValue | undefined;
  /** What a screen reader calls it, where the field's name alone would not say whose it is. */
  label?: string;
  empty?: string;
  /** In a table's row, which does not grow. */
  line?: boolean;
  onChange: Change;
}) {
  const t = useTheme();
  const switchColors = useSwitchColors(t.notes);
  const { value, read, send } = useSentValue(saved, onChange);
  const [open, setOpen] = useState(false);
  const words = valueWords(field, value);
  const shown = (
    <Text
      numberOfLines={line ? 1 : undefined}
      style={{ color: words ? t.ink : t.secondary, fontSize: line ? 15 : 16 }}
    >
      {words || empty}
    </Text>
  );
  switch (field.type) {
    case "checkbox":
      return (
        <View style={{ alignItems: "flex-start" }}>
          <Switch
            accessibilityLabel={label}
            value={value === true}
            onValueChange={(on) => void send(on)}
            {...switchColors}
          />
        </View>
      );
    case "select":
    case "multi_select": {
      const many = field.type === "multi_select";
      const choices = (from: NoteValue | undefined) =>
        Array.isArray(from) ? from : from ? [String(from)] : [];
      const chosen = choices(value);
      const options = labeledChoices(field);
      return (
        <Dropdown
          label={`${label}, ${words || "empty"}`}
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
                    const now = choices(read());
                    const on = now.includes(id);
                    if (!many) return void send(on ? null : id);
                    const next = on ? now.filter((one) => one !== id) : [...now, id];
                    void send(next.length ? next : null);
                  },
                };
              }),
            },
          ]}
          style={{ minHeight: touchTarget, justifyContent: "center" }}
        >
          {shown}
        </Dropdown>
      );
    }
    case "date":
      if (open && line)
        return (
          <DatePick
            bare
            label={label}
            value={typeof value === "string" ? value : null}
            onChange={(day) => void send(day)}
            onClose={() => setOpen(false)}
          />
        );
      return open ? (
        <DateField
          label={label}
          dateOnly
          open
          leaves
          value={typeof value === "string" ? value : null}
          onChange={(day) => void send(day)}
          onClose={() => setOpen(false)}
        />
      ) : (
        <RowPressable
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${words || "empty"}`}
          onPress={() => setOpen(true)}
          style={{ minHeight: touchTarget, justifyContent: "center" }}
        >
          {shown}
        </RowPressable>
      );
    default:
      return (
        <WordsValue
          field={field}
          value={value}
          label={label}
          empty={empty}
          line={line}
          onChange={onChange}
        />
      );
  }
}

/** Words, a number or a link: kept once the person leaves the field. */
function WordsValue({
  field,
  value,
  label,
  empty,
  line,
  onChange,
}: {
  field: NoteField;
  value: NoteValue | undefined;
  label: string;
  empty: string;
  line: boolean;
  onChange: Change;
}) {
  const t = useTheme();
  const saved = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const keep = async () => {
    if (draft === null || draft.trim() === saved) return setDraft(null);
    const text = draft.trim();
    let next: NoteValue | null = null;
    if (text) {
      next =
        field.type === "number"
          ? Number(text.replace(/,/g, ""))
          : field.type === "url" && !/^[a-z]+:/i.test(text)
            ? `https://${text}`
            : text;
      const wrong = noteValueProblem(field, next);
      if (wrong) return setProblem(wrong);
    }
    setProblem(null);
    // What was typed stays in the field until it is saved.
    if (await onChange(next)) setDraft((now) => (now === draft ? null : now));
  };
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center" }}>
      <TextInput
        accessibilityLabel={label}
        value={draft ?? saved}
        placeholder={empty}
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
        onBlur={() => void keep()}
        onSubmitEditing={() => void keep()}
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: line ? (problem ? 28 : 48) : touchTarget,
          padding: 0,
          color: t.ink,
          fontSize: line ? 15 : 16,
        }}
      />
      {field.type === "url" && !!saved && draft === null && (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`Open ${label}`}
          onPress={() => void Linking.openURL(saved).catch(() => {})}
          style={{
            width: touchTarget,
            height: touchTarget,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="link" size={18} color={t.information} />
        </Pressable>
      )}
      {problem && (
        <Text
          accessibilityRole="alert"
          numberOfLines={line ? 1 : undefined}
          style={{ width: "100%", color: t.destructive, fontSize: line ? 12 : 13 }}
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
  onSave: (fields: NoteField[], work: ToastId) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState<NoteField[]>([...fields]);
  const [saving, setSaving] = useState(false);
  const change = (id: string, patch: Partial<NoteField>) =>
    setDraft((now) => now.map((field) => (field.id === id ? { ...field, ...patch } : field)));
  const close = () => {
    if (JSON.stringify(draft) === JSON.stringify(fields)) return onClose();
    confirm("Leave without keeping your changes?", "The fields stay as they were.", onClose, true);
  };
  const invalid = draft.some((field) => !!noteChoiceProblem(field));
  const save = async () => {
    if (invalid) return;
    const work = actionToast("Saving fields…").loading();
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
      work,
    );
    setSaving(false);
    if (!kept) return;
    actionToast("Fields saved").success({ id: work });
    onClose();
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Fields" label="Cancel" disabled={saving} onClose={close} />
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
        <FormSave
          label="Done"
          workspace="notes"
          disabled={saving || invalid}
          onPress={() => void save()}
        />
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
      end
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
  const problem = noteChoiceProblem({ options });
  const labels = labeledChoices({ options });
  return (
    <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
      {options.map((option, index) => (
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
            accessibilityLabel={`Remove ${labels[index]?.name || "choice"}`}
            onPress={() => onChange(options.filter(({ id }) => id !== option.id))}
            style={{
              width: touchTarget,
              height: touchTarget,
              alignItems: "flex-end",
              justifyContent: "center",
            }}
          >
            <Icon name="cancel" size={16} color={t.secondary} />
          </Pressable>
        </View>
      ))}
      {problem && (
        <Text accessibilityRole="alert" style={{ color: t.destructive, fontSize: 13 }}>
          {problem}
        </Text>
      )}
      <RowPressable
        accessibilityRole="button"
        onPress={() => onChange([...options, { id: newFieldId(), name: "" }])}
        style={{ minHeight: touchTarget, justifyContent: "center" }}
      >
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>Add choice</Text>
      </RowPressable>
    </View>
  );
}
