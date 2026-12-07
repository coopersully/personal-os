import {
  type KnowledgeLifecycleInput,
  type KnowledgeMutationInput,
  type KnowledgeRecord,
  knowledgeLifecycleInputSchema,
  knowledgeMutationInputSchema,
  knowledgePurposeSchema,
  knowledgeTagsInputSchema,
  knowledgeTagsMax,
  knowledgeWorkspaceSchema,
  knowledgeWriteContentSchema,
} from "@personal-os/domain";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import {
  type MemoryContent,
  memoryContent,
  memoryKinds,
  memoryLabel,
  memorySummary,
} from "./presentation";

type Kind = MemoryContent["kind"];
type FieldSpec = { name: string; label: string; choices?: readonly string[]; multi?: boolean };
const subject = { name: "subject", label: "Subject" };
const dates = [
  { name: "validFrom", label: "Starts (ISO date and time)" },
  { name: "validUntil", label: "Ends (ISO date and time)" },
];
const contentFields: Record<Kind, readonly FieldSpec[]> = {
  fact: [subject, { name: "predicate", label: "Fact" }],
  preference: [subject, { name: "key", label: "Preference" }],
  relationship: [
    { name: "subjectId", label: "First memory ID" },
    { name: "objectId", label: "Second memory ID" },
    { name: "relationship", label: "Relationship" },
    { name: "direction", label: "Direction", choices: ["directed", "bidirectional"] },
  ],
  goal: [{ name: "goalId", label: "Goal ID" }],
  constraint: [
    subject,
    { name: "condition", label: "Condition", multi: true },
    { name: "boundary", label: "Boundary", multi: true },
    ...dates,
  ],
  routine: [
    subject,
    { name: "recurrence", label: "Recurrence" },
    { name: "classification", label: "Origin", choices: ["stated", "observed"] },
    ...dates,
  ],
  decision: [
    subject,
    { name: "option", label: "Decision" },
    { name: "reason", label: "Reason", multi: true },
  ],
  entity_meaning: [
    { name: "recordId", label: "Memory ID" },
    { name: "meaning", label: "Meaning", multi: true },
    { name: "purpose", label: "Source purpose", choices: knowledgePurposeSchema.options },
  ],
  inference: [
    subject,
    { name: "proposition", label: "Proposition", multi: true },
    { name: "uncertainty", label: "Uncertainty", multi: true },
    { name: "reviewCondition", label: "Review condition", multi: true },
  ],
};
const valueTypes = ["string", "boolean", "integer", "date"] as const;

/** Tags typed as a comma-separated list; the API normalizes and files them. */
function tagsDraft(text: string, record?: Pick<KnowledgeRecord, "tags">) {
  const parsed = knowledgeTagsInputSchema.safeParse(
    text
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
  );
  const changed =
    !record ||
    !parsed.success ||
    JSON.stringify([...parsed.data].sort()) !== JSON.stringify([...record.tags].sort());
  return { parsed, changed };
}

function fieldDraft(content?: MemoryContent): Record<string, string> {
  if (!content) return { subject: "owner", valueType: "string" };
  const draft = Object.fromEntries(
    Object.entries(content.value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  if (content.kind === "fact" || content.kind === "preference") {
    draft.valueType = content.value.value.type;
    draft.value = String(content.value.value.value);
  }
  return draft;
}

export function memoryClaimFields(content: MemoryContent): Array<[string, string]> {
  const draft = fieldDraft(content);
  const fields: Array<[string, string]> = [
    ["Type", memoryLabel(content.kind)],
    ...contentFields[content.kind].map(({ name, label }): [string, string] => [
      label,
      draft[name] ?? "",
    ]),
  ];
  if (content.kind === "fact" || content.kind === "preference") {
    fields.push(
      ["Value type", memoryLabel(content.value.value.type)],
      ["Value", String(content.value.value.value)],
    );
  }
  if (
    (content.kind === "decision" || content.kind === "inference") &&
    content.value.evidenceIds.length
  ) {
    fields.push(["Evidence IDs", content.value.evidenceIds.join(", ")]);
  }
  return fields;
}

function contentDraft(kind: Kind, draft: Record<string, string>, original?: MemoryContent) {
  const value: Record<string, unknown> = Object.fromEntries(
    contentFields[kind].map(({ name, choices }) => [name, draft[name] ?? choices?.[0] ?? ""]),
  );
  if (kind === "fact" || kind === "preference") {
    const type = draft.valueType ?? "string";
    const raw = draft.value ?? "";
    // Only whole-number text converts: Number("1.0000000000000001") is 1, which would hide the
    // fraction from the schema. Anything else stays text, which the integer schema rejects.
    const whole = raw.trim();
    value.value = {
      type,
      value:
        type === "integer" && /^-?\d+$/.test(whole)
          ? Number(whole)
          : type === "boolean"
            ? raw !== "false"
            : raw,
    };
  }
  if (kind === "decision" || kind === "inference")
    value.evidenceIds = original?.kind === kind ? original.value.evidenceIds : [];
  return knowledgeWriteContentSchema.safeParse({ kind, value });
}

const tagsRequirement = `Add 1 to ${knowledgeTagsMax} tags, separated by commas.`;

/** Every field the draft would fail on, keyed by field name, with its correction. */
function validationErrors(
  parsed: ReturnType<typeof contentDraft>,
  tagsValid: boolean,
): Record<string, string> {
  const errors: Record<string, string> = parsed.success
    ? {}
    : Object.fromEntries(
        parsed.error.issues.map((issue) =>
          issue.path[1] === undefined
            ? ["content", "Reduce the size of this memory."]
            : [String(issue.path[1]), "Enter a valid value."],
        ),
      );
  if (!tagsValid) errors.tags = `Enter 1 to ${knowledgeTagsMax} tags, separated by commas.`;
  return errors;
}

/** The whole control is inside the viewport, so focusing it shows its error. */
function fullyVisible(element: HTMLElement) {
  const { top, left, bottom, right } = element.getBoundingClientRect();
  return top >= 0 && left >= 0 && bottom <= window.innerHeight && right <= window.innerWidth;
}

function PurposeFields({
  selected,
  change,
  disabled,
}: {
  selected: KnowledgeRecord["purposes"];
  change: (next: KnowledgeRecord["purposes"]) => void;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <FieldSet>
      <FieldLegend>Uses</FieldLegend>
      <FieldDescription>Leave these empty to use this memory everywhere.</FieldDescription>
      <FieldGroup className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        {knowledgePurposeSchema.options.map((purpose) => (
          <Field key={purpose} orientation="horizontal">
            <Checkbox
              id={`${id}-${purpose}`}
              checked={selected.includes(purpose)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                change(
                  checked ? [...selected, purpose] : selected.filter((entry) => entry !== purpose),
                )
              }
            />
            <FieldLabel htmlFor={`${id}-${purpose}`}>{memoryLabel(purpose)}</FieldLabel>
          </Field>
        ))}
      </FieldGroup>
    </FieldSet>
  );
}

function MemorySelect({
  id,
  value,
  choices,
  change,
  disabled,
  label,
  error,
}: {
  id: string;
  value: string;
  choices: readonly string[];
  change: (value: string) => void;
  disabled: boolean;
  label?: (value: string) => string;
  /** The id of this control's visible error, when it has one. */
  error?: string | undefined;
}) {
  return (
    <NativeSelect
      id={id}
      value={value}
      onChange={(event) => change(event.target.value)}
      disabled={disabled}
      aria-invalid={Boolean(error)}
      aria-describedby={error}
      className="w-full"
    >
      {choices.map((choice) => (
        <NativeSelectOption key={choice} value={choice}>
          {(label ?? memoryLabel)(choice)}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/**
 * The person may set any workspace. Narrowing from every workspace is a `restrict`, which agents
 * may also do; anything else is the person-only `widen`.
 */
export function MemoryWorkspace({
  record,
  disabled,
  onSave,
  onInvalid,
  footer,
}: {
  record: KnowledgeRecord;
  disabled: boolean;
  onSave: (input: KnowledgeLifecycleInput) => void;
  onInvalid: () => void;
  footer: ReactNode;
}) {
  const id = useId();
  const [workspace, setWorkspace] = useState<string>(record.scope.workspace ?? "");
  const unchanged = workspace === (record.scope.workspace ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || unchanged) return;
    const parsed = knowledgeLifecycleInputSchema.safeParse({
      action: record.scope.workspace === null ? "restrict" : "widen",
      recordId: record.id,
      expectedRevision: record.revision,
      mutationKey: crypto.randomUUID(),
      workspace: workspace || null,
    });
    if (!parsed.success) {
      onInvalid();
      return;
    }
    onSave(parsed.data);
  }

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-workspace`}>Workspace</FieldLabel>
          <MemorySelect
            id={`${id}-workspace`}
            value={workspace}
            change={setWorkspace}
            choices={["", ...knowledgeWorkspaceSchema.options]}
            label={(entry) => (entry ? memoryLabel(entry) : "All workspaces")}
            disabled={disabled}
          />
        </Field>
      </FieldGroup>
      <div className="grid gap-2 sm:grid-cols-2">
        {footer}
        <Button type="submit" disabled={disabled || unchanged}>
          Save workspace
        </Button>
      </div>
    </form>
  );
}

export function RecordEditor({
  record,
  initialContent,
  disabled,
  onSave,
  onInvalid,
  footer,
}: {
  record?: KnowledgeRecord;
  /** Content to start the draft from instead of the record's, such as an agent's proposal. */
  initialContent?: MemoryContent | undefined;
  disabled: boolean;
  onSave: (input: KnowledgeMutationInput | KnowledgeLifecycleInput) => void;
  onInvalid: () => void;
  footer: ReactNode;
}) {
  const id = useId();
  const original = record ? memoryContent(record) : undefined;
  const start = initialContent ?? original;
  const [kind, setKind] = useState<Kind>(start?.kind ?? "fact");
  const [draft, setDraft] = useState(() => fieldDraft(start));
  const [workspace, setWorkspace] = useState(record?.scope.workspace ?? "");
  const [purposes, setPurposes] = useState<KnowledgeRecord["purposes"]>([]);
  const [sensitive, setSensitive] = useState(false);
  const [core, setCore] = useState(false);
  const [tagText, setTagText] = useState(record?.tags.join(", ") ?? "");
  // When the editor moves to a later revision (after reviewing a conflict), a tag draft the
  // person never edited follows that revision's tags, so saving never drops a tag another writer
  // added. Once the person edits the tags, their draft stays as typed across every later review,
  // even when an intervening revision happens to match it.
  const [tagsEdited, setTagsEdited] = useState(false);
  const [tagBase, setTagBase] = useState(record?.tags ?? []);
  if (record && record.tags !== tagBase) {
    setTagBase(record.tags);
    if (!tagsEdited) setTagText(record.tags.join(", "));
  }
  // The fields a failed save marked. Each stays marked only while it is still invalid, so a
  // correction clears its error as the person types; untouched fields are never marked early.
  const [marked, setMarked] = useState<string[]>([]);
  // Counts failed saves that show and focus a summary linking to the invalid fields: more than
  // one, or a single one outside the viewport. A single visible invalid field is focused instead.
  const [summaryRequest, setSummaryRequest] = useState(0);
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (summaryRequest) summaryRef.current?.focus();
  }, [summaryRequest]);

  const change = (key: string, value: string) =>
    setDraft((previous) => ({ ...previous, [key]: value }));

  const parsed = contentDraft(kind, draft, original);
  const tags = tagsDraft(tagText, record);
  const invalid = validationErrors(parsed, tags.parsed.success);
  const errors = Object.fromEntries(
    marked.flatMap((key) => (invalid[key] ? [[key, invalid[key]]] : [])),
  );
  const unchanged = Boolean(
    record &&
      parsed.success &&
      JSON.stringify(parsed.data) === JSON.stringify(original) &&
      !tags.changed,
  );

  /** Fields in the order they appear, so focus and the summary follow the form. */
  const fieldOrder: ReadonlyArray<readonly [key: string, inputId: string, label: string]> = [
    ["content", `${id}-type`, "Memory type"],
    ...contentFields[kind].map(({ name, label }) => [name, `${id}-${name}`, label] as const),
    ["value", `${id}-value`, "Value"],
    ["tags", `${id}-tags`, "Tags"],
  ];
  const summaryEntries = summaryRequest
    ? fieldOrder.flatMap(([key, inputId, label]) =>
        errors[key] ? [{ key, inputId, label, message: errors[key] }] : [],
      )
    : [];

  function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || unchanged) return;
    const keys = Object.keys(invalid);
    if (keys.length) {
      setMarked(keys);
      const first = fieldOrder.find(([key]) => keys.includes(key));
      const field = first ? document.getElementById(first[1]) : null;
      if (keys.length === 1 && field && fullyVisible(field)) {
        setSummaryRequest(0);
        field.focus();
      } else {
        setSummaryRequest((count) => count + 1);
      }
      onInvalid();
      return;
    }
    if (!parsed.success || !tags.parsed.success) return;
    const content = parsed.data;
    const summary = memorySummary(content);
    const wording = `${summary.title}. ${summary.text}`;
    const evidence =
      wording.length <= 2048 && content.kind !== "inference"
        ? [{ type: "statement" as const, wording }]
        : [];
    const mutationKey = crypto.randomUUID();
    const input = record
      ? knowledgeLifecycleInputSchema.safeParse({
          action: "revise",
          recordId: record.id,
          expectedRevision: record.revision,
          mutationKey,
          content,
          ...(JSON.stringify(content) !== JSON.stringify(original) && evidence.length
            ? { evidence }
            : {}),
          ...(tags.changed ? { tags: tags.parsed.data } : {}),
        })
      : knowledgeMutationInputSchema.safeParse({
          mutationKey,
          content,
          evidence,
          scope: { workspace: workspace || null },
          tags: tags.parsed.data,
          ...(purposes.length ? { purposes } : {}),
          core,
          sensitivity: sensitive ? "sensitive" : "standard",
        });
    if (!input.success) {
      onInvalid();
      return;
    }
    setMarked([]);
    setSummaryRequest(0);
    onSave(input.data);
  }

  const typed = kind === "fact" || kind === "preference";
  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
      {summaryEntries.length ? (
        <section
          ref={summaryRef}
          tabIndex={-1}
          aria-labelledby={`${id}-error-summary`}
          className="rounded-md border border-destructive/50 p-3 text-sm outline-none focus-visible:border-destructive"
        >
          <p id={`${id}-error-summary`} className="font-medium text-destructive">
            Fix {summaryEntries.length === 1 ? "this field" : "these fields"} to save
          </p>
          <ul className="mt-1 flex flex-col gap-1">
            {summaryEntries.map(({ key, inputId, label, message }) => (
              <li key={key}>
                <a
                  href={`#${inputId}`}
                  className="underline underline-offset-2"
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(inputId)?.focus();
                  }}
                >
                  {label}: {message}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <FieldGroup>
        <Field data-invalid={Boolean(errors.content)}>
          <FieldLabel htmlFor={`${id}-type`}>Memory type</FieldLabel>
          <MemorySelect
            id={`${id}-type`}
            value={kind}
            choices={memoryKinds}
            disabled={disabled}
            // The size correction belongs to the whole content; this control receives its focus.
            error={errors.content ? `${id}-type-error` : undefined}
            change={(entry) => {
              setKind(entry as Kind);
              setDraft(fieldDraft());
              // A new type replaces the content fields, so only their marks go; Tags is unchanged.
              setMarked((previous) => previous.filter((key) => key === "tags"));
            }}
          />
          {errors.content ? (
            <FieldError id={`${id}-type-error`}>{errors.content}</FieldError>
          ) : null}
        </Field>
        {contentFields[kind].map(({ name, label, choices, multi }) => {
          const inputId = `${id}-${name}`;
          const InputControl = multi ? Textarea : Input;
          return (
            <Field key={name} data-invalid={Boolean(errors[name])}>
              <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
              {choices ? (
                <MemorySelect
                  id={inputId}
                  value={draft[name] ?? choices[0] ?? ""}
                  choices={choices}
                  change={(value) => change(name, value)}
                  disabled={disabled}
                  error={errors[name] ? `${inputId}-error` : undefined}
                />
              ) : (
                <InputControl
                  id={inputId}
                  value={draft[name] ?? ""}
                  disabled={disabled}
                  aria-invalid={Boolean(errors[name])}
                  aria-describedby={errors[name] ? `${inputId}-error` : undefined}
                  onChange={(event) => change(name, event.target.value)}
                />
              )}
              {errors[name] ? (
                <FieldError id={`${inputId}-error`}>{errors[name]}</FieldError>
              ) : null}
            </Field>
          );
        })}
        {typed ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-value-type`}>Value type</FieldLabel>
              <MemorySelect
                id={`${id}-value-type`}
                value={draft.valueType ?? "string"}
                choices={valueTypes}
                disabled={disabled}
                label={(entry) =>
                  ({ string: "Text", boolean: "Yes or no", integer: "Whole number", date: "Date" })[
                    entry
                  ] ?? entry
                }
                change={(value) => {
                  change("valueType", value);
                  change("value", "");
                }}
              />
            </Field>
            <Field data-invalid={Boolean(errors.value)}>
              <FieldLabel htmlFor={`${id}-value`}>Value</FieldLabel>
              {draft.valueType === "boolean" ? (
                <MemorySelect
                  id={`${id}-value`}
                  value={draft.value || "true"}
                  choices={["true", "false"]}
                  label={(entry) => (entry === "true" ? "Yes" : "No")}
                  change={(value) => change("value", value)}
                  disabled={disabled}
                />
              ) : (
                <Input
                  id={`${id}-value`}
                  value={draft.value ?? ""}
                  disabled={disabled}
                  type={draft.valueType === "date" ? "date" : "text"}
                  inputMode={draft.valueType === "integer" ? "numeric" : undefined}
                  aria-invalid={Boolean(errors.value)}
                  aria-describedby={errors.value ? `${id}-value-error` : undefined}
                  onChange={(event) => change("value", event.target.value)}
                />
              )}
              {errors.value ? (
                <FieldError id={`${id}-value-error`}>{errors.value}</FieldError>
              ) : null}
            </Field>
          </>
        ) : null}
        <Field data-invalid={Boolean(errors.tags)}>
          <FieldLabel htmlFor={`${id}-tags`}>Tags</FieldLabel>
          <Input
            id={`${id}-tags`}
            value={tagText}
            disabled={disabled}
            placeholder="family, planning"
            aria-invalid={Boolean(errors.tags)}
            aria-describedby={
              errors.tags ? `${id}-tags-description ${id}-tags-error` : `${id}-tags-description`
            }
            onChange={(event) => {
              setTagText(event.target.value);
              setTagsEdited(true);
            }}
          />
          <FieldDescription id={`${id}-tags-description`}>{tagsRequirement}</FieldDescription>
          {errors.tags ? <FieldError id={`${id}-tags-error`}>{errors.tags}</FieldError> : null}
        </Field>
        {!record ? (
          <>
            <Field>
              <FieldLabel htmlFor={`${id}-workspace`}>Workspace</FieldLabel>
              <MemorySelect
                id={`${id}-workspace`}
                value={workspace}
                choices={["", ...knowledgeWorkspaceSchema.options]}
                disabled={disabled}
                label={(entry) => (entry ? memoryLabel(entry) : "All workspaces")}
                change={setWorkspace}
              />
            </Field>
            <PurposeFields selected={purposes} change={setPurposes} disabled={disabled} />
            <Field orientation="horizontal" data-disabled={sensitive}>
              <Checkbox
                id={`${id}-core`}
                checked={core}
                disabled={disabled || sensitive}
                aria-describedby={sensitive ? `${id}-core-sensitive` : undefined}
                onCheckedChange={(value) => setCore(value === true)}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-core`}>Load at session start</FieldLabel>
                {sensitive ? (
                  <FieldDescription id={`${id}-core-sensitive`}>
                    Sensitive memories never load at session start.
                  </FieldDescription>
                ) : null}
              </FieldContent>
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id={`${id}-private`}
                checked={sensitive}
                disabled={disabled}
                onCheckedChange={(value) => {
                  setSensitive(value === true);
                  // The core never loads sensitive memory, so marking it sensitive clears Core.
                  if (value === true) setCore(false);
                }}
              />
              <FieldLabel htmlFor={`${id}-private`}>Sensitive</FieldLabel>
            </Field>
          </>
        ) : null}
      </FieldGroup>
      <div className="grid gap-2 sm:grid-cols-2">
        {footer}
        <Button type="submit" disabled={disabled || unchanged}>
          Save memory
        </Button>
      </div>
    </form>
  );
}
