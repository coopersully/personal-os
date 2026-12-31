import {
  type NoteField,
  type NoteFilter,
  type NoteFilterOp,
  noteFilterField,
  noteFilterOpsFor,
  noteFilterSchema,
  noteOwnFields,
} from "@personal-os/domain";
import { useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Dropdown, type DropdownGroup } from "../../components/dropdown";
import { Icon } from "../../components/icons";
import { touchTarget, useTheme, withAlpha } from "../../theme";
import { afterMenu } from "./after-menu";
import { DatePick } from "./date-pick";
import { fieldTypes, labeledChoices } from "./field-logic";
import { filterWords, firstFilter, opWords, spanWords } from "./view-logic";

/** A filter whose words, number or date is still being given. */
type Draft = {
  /** The view it belongs to. In another one there is nothing being given. */
  key: string;
  at: number | null;
  field: string;
  op: NoteFilterOp;
  text: string;
  problem?: string;
};
const typedOps: readonly NoteFilterOp[] = ["contains", "over", "under"];

/** What a view leaves out: a chip for each filter, and the button for another. */
export function useFilters({
  key,
  filters,
  fields,
  onChange,
}: {
  key: string;
  filters: readonly NoteFilter[];
  fields: readonly NoteField[];
  onChange: (filters: NoteFilter[]) => void;
}) {
  const t = useTheme();
  const [begun, setDraft] = useState<Draft | null>(null);
  const draft = begun?.key === key ? begun : null;
  const day = useRef<string | null>(null);
  const live = (some: readonly NoteFilter[]) =>
    some.filter((filter) => noteFilterField(filter, fields));
  const all: NoteField[] = [...noteOwnFields.slice(0, 1), ...fields, ...noteOwnFields.slice(1)];
  const put = (at: number | null, filter: NoteFilter) =>
    // One that asks for a field that is gone does nothing, and goes with the next change.
    onChange(
      live(at === null ? [...filters, filter] : filters.map((one, n) => (n === at ? filter : one))),
    );
  const ask = (next: Omit<Draft, "key">) => {
    day.current = /^\d{4}-/.test(next.text) ? next.text : null;
    afterMenu(() => setDraft({ key, ...next }));
  };
  const begin = (field: NoteField) => {
    const first = firstFilter(field);
    if (first) return put(null, first);
    const [op] = noteFilterOpsFor[field.type];
    ask({ at: null, field: field.id, op: op as NoteFilterOp, text: "" });
  };
  const finish = () => {
    if (!draft) return;
    const { at, field, op, text } = draft;
    const typed = text.trim();
    if (!typed) return setDraft(null);
    const value = op === "contains" ? typed : Number(typed.replace(/,/g, "") || Number.NaN);
    const made = noteFilterSchema.safeParse({ field, op, value });
    if (!made.success) return setDraft({ ...draft, problem: "Needs a number." });
    setDraft(null);
    put(at, made.data);
  };
  const dated = draft && (draft.op === "before" || draft.op === "after") ? draft : null;
  const chips = (
    <>
      {filters.map((filter, at) => {
        const field = noteFilterField(filter, fields);
        if (!field || (draft?.at === at && !dated)) return null;
        const words = filterWords(filter, fields);
        return (
          <View
            // biome-ignore lint/suspicious/noArrayIndexKey: two filters can ask the same.
            key={`${filter.field}:${at}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              maxWidth: "100%",
              height: chip,
              borderRadius: chip / 2,
              backgroundColor: withAlpha(t.notes, t.dark ? 0.3 : 0.16),
            }}
          >
            <Dropdown
              label={`Filter, ${words}`}
              menuLabel={field.name}
              groups={choicesFor(filter, field, (next) => {
                if ("op" in next && !("field" in next))
                  ask({
                    at,
                    field: field.id,
                    op: next.op,
                    text: next.op === filter.op ? String(filter.value ?? "") : "",
                  });
                else put(at, next as NoteFilter);
              })}
              style={{ height: chip, justifyContent: "center", paddingLeft: 13, flexShrink: 1 }}
            >
              <Text
                numberOfLines={1}
                maxFontSizeMultiplier={1.4}
                style={{ color: t.ink, fontSize: 14, fontWeight: "500" }}
              >
                {words}
              </Text>
            </Dropdown>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove filter, ${words}`}
              onPress={() => onChange(live(filters.filter((_, n) => n !== at)))}
              hitSlop={6}
              style={({ pressed }) => ({
                width: 32,
                height: chip,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <Icon name="cancel" size={13} color={t.ink} />
            </Pressable>
          </View>
        );
      })}
      {draft && !dated && (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            height: chip,
            borderRadius: chip / 2,
            paddingHorizontal: 13,
            backgroundColor: withAlpha(t.notes, t.dark ? 0.3 : 0.16),
          }}
        >
          <Text style={{ color: t.ink, fontSize: 14, fontWeight: "500" }}>
            {all.find(({ id }) => id === draft.field)?.name} {opWords[draft.op]}
          </Text>
          <TextInput
            autoFocus
            accessibilityLabel={`${all.find(({ id }) => id === draft.field)?.name} ${opWords[draft.op]}`}
            value={draft.text}
            maxLength={200}
            keyboardType={draft.op === "contains" ? "default" : "numbers-and-punctuation"}
            returnKeyType="done"
            onChangeText={(text) => {
              const { problem: _, ...rest } = draft;
              setDraft({ ...rest, text });
            }}
            onSubmitEditing={finish}
            onBlur={finish}
            style={{ width: 110, height: chip, padding: 0, color: t.ink, fontSize: 14 }}
          />
        </View>
      )}
      {draft?.problem && (
        <Text accessibilityRole="alert" style={{ color: t.destructive, fontSize: 14 }}>
          {draft.problem}
        </Text>
      )}
      {dated && (
        <DatePick
          label={`${all.find(({ id }) => id === dated.field)?.name} ${opWords[dated.op]}`}
          value={/^\d{4}-/.test(dated.text) ? dated.text : null}
          onChange={(chosen) => {
            day.current = chosen;
            setDraft({ ...dated, text: chosen ?? "" });
          }}
          onClose={() => {
            const { at, field, op } = dated;
            const made = noteFilterSchema.safeParse({ field, op, value: day.current });
            setDraft(null);
            // Leaving the field and Return both close it, and it is kept once.
            day.current = null;
            if (made.success) put(at, made.data);
          }}
        />
      )}
    </>
  );
  const button = live(filters).length < 10 && (
    <Dropdown
      label="Add a filter"
      menuLabel="Filter by"
      groups={[
        {
          id: "fields",
          items: all.map((field) => ({
            id: field.id,
            label: field.name,
            icon: fieldTypes[field.type].icon,
            onPress: () => begin(field),
          })),
        },
      ]}
      style={{ height: touchTarget, justifyContent: "center", paddingHorizontal: 6 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="add" size={14} color={t.secondary} />
        <Text style={{ color: t.secondary, fontSize: 14, fontWeight: "500" }}>Filter</Text>
      </View>
    </Dropdown>
  );
  return { chips, button };
}
const chip = 34;

/** A chip's menu. What needs typing hands back only its question. */
function choicesFor(
  filter: NoteFilter,
  field: NoteField,
  onPick: (next: NoteFilter | { op: NoteFilterOp }) => void,
): DropdownGroup[] {
  const ops = noteFilterOpsFor[field.type];
  const values = Array.isArray(filter.value) ? filter.value : [];
  const options = labeledChoices(field);
  const chosen = filter.op === "any" || filter.op === "none";
  const groups: DropdownGroup[] = [
    {
      id: "op",
      items: ops
        .filter((op) => op !== "in")
        .map((op) => ({
          id: op,
          label: op === "before" || op === "after" ? `${opWords[op]}…` : opWords[op],
          choice: "radio",
          selected: filter.op === op,
          onPress: () => {
            if (typedOps.includes(op) || op === "before" || op === "after") return onPick({ op });
            if (op === "any" || op === "none") {
              const [first] = options;
              const value = values.length ? values : first ? [first.id] : [];
              return value.length ? onPick({ field: field.id, op, value }) : undefined;
            }
            onPick({ field: field.id, op });
          },
        })),
    },
  ];
  if (field.type === "date")
    groups.unshift({
      id: "span",
      items: spanWords.map(([span, label]) => ({
        id: span,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        choice: "radio",
        selected: filter.op === "in" && filter.value === span,
        onPress: () => onPick({ field: field.id, op: "in", value: span }),
      })),
    });
  if (options.length && (field.type === "select" || field.type === "multi_select"))
    groups.push({
      id: "choices",
      items: options.map(({ id, name }) => {
        const selected = chosen && values.includes(id);
        return {
          id,
          label: name,
          choice: "checkbox",
          selected,
          stays: true,
          onPress: () => {
            const value = selected
              ? values.filter((one) => one !== id)
              : [...(chosen ? values : []), id];
            // The last one stays: a filter without a choice asks nothing.
            if (value.length)
              onPick({ field: field.id, op: filter.op === "none" ? "none" : "any", value });
          },
        };
      }),
    });
  return groups;
}
