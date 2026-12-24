import {
  type KnowledgeLifecycleInput,
  type KnowledgeMutationInput,
  type KnowledgeOverviewMemory,
  type KnowledgeRecord,
  knowledgeLifecycleInputSchema,
  knowledgeMutationInputSchema,
  knowledgePurposeSchema,
  knowledgeTagsInputSchema,
  knowledgeWorkspaceSchema,
} from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { View } from "react-native";
import { FootButton, FootButtons } from "../../components/forms/foot-buttons";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { MoreOptions } from "../../components/forms/more-options";
import { hasPictures } from "../../components/picture-chrome";
import { useTheme } from "../../theme";
import { Field, Section, ToggleRow } from "../goals/controls";
import { SettingsActionRow } from "../settings/settings-row";
import { MemoryChoice, MemoryNote, MemoryText } from "./controls";
import {
  contentDraft,
  contentFields,
  correctedBy,
  type DraftConflict,
  fieldDraft,
  isSentence,
  type Kind,
  memoryContent,
  memoryKinds,
  memoryLabel,
  memorySummary,
  rebaseClaim,
  sentenceDraft,
  sentenceTitle,
  valueTypes,
} from "./presentation";
import { RememberFields } from "./remember-fields";

type Purpose = KnowledgeRecord["purposes"][number];
type Scope = KnowledgeRecord["scope"]["workspace"];
type Sensitivity = KnowledgeRecord["sensitivity"];
export type EditMode = "edit" | "supersede";
/** Every memory carries a tag; one the person leaves blank is filed here. */
const standardTag = "personal";

/** Tags typed as a comma-separated list; the API normalizes and files them. */
function tagsDraft(text: string, record?: KnowledgeRecord) {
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
  return { tags: parsed.success ? parsed.data : undefined, changed };
}

type PermissionDraft = {
  workspace: Scope;
  purposes: Purpose[];
  sensitivity: Sensitivity;
  core: boolean;
};
const emptyPermissions: PermissionDraft = {
  workspace: null,
  purposes: [],
  sensitivity: "standard",
  core: false,
};

function Permissions({
  value,
  change,
  disabled,
}: {
  value: PermissionDraft;
  change: (value: PermissionDraft) => void;
  disabled: boolean;
}) {
  return (
    <>
      <Section title="Who can use it">
        <MemoryChoice
          label="Workspace"
          value={value.workspace ?? ""}
          choices={["", ...knowledgeWorkspaceSchema.options]}
          labels={{ "": "All workspaces" }}
          onChange={(workspace) => change({ ...value, workspace: workspace || null })}
          disabled={disabled}
        />
        <ToggleRow
          label="Core memory"
          detail={
            value.sensitivity === "sensitive"
              ? "Private memories never load at session start."
              : "Agents load it at the start of every session."
          }
          value={value.core}
          onChange={(core) => change({ ...value, core })}
          disabled={disabled || value.sensitivity === "sensitive"}
        />
      </Section>
      <Section title="Uses (leave all off for every use)">
        {knowledgePurposeSchema.options.map((purpose) => (
          <ToggleRow
            key={purpose}
            label={memoryLabel(purpose)}
            value={value.purposes.includes(purpose)}
            onChange={(allowed) =>
              change({
                ...value,
                purposes: allowed
                  ? [...value.purposes, purpose]
                  : value.purposes.filter((item) => item !== purpose),
              })
            }
            disabled={disabled}
          />
        ))}
      </Section>
    </>
  );
}

export function MemoryEditor({
  mode,
  record,
  initial,
  disabled,
  onDirty,
  onSave,
  onInvalid,
  layout,
  known = [],
}: {
  mode: "add" | EditMode;
  record?: KnowledgeRecord;
  /** Content to start editing from instead of the record's, such as an agent's proposal. */
  initial?: KnowledgeRecord["content"];
  disabled: boolean;
  onDirty: () => void;
  /** `replaces` is a memory the person chose to retire for the new one. */
  onSave: (input: KnowledgeLifecycleInput | KnowledgeMutationInput, replaces?: string) => void;
  onInvalid: () => void;
  layout: (fields: React.ReactNode, save: React.ReactNode) => React.ReactNode;
  /** What nohmi already knows, to offer replacing the one a new sentence corrects. */
  known?: readonly KnowledgeOverviewMemory[];
}) {
  const t = useTheme();
  // Remembering something on iPhone is one sentence, what it is about and who may read it.
  const remember = hasPictures && mode === "add";
  const [about, setAbout] = useState<string | null>(null);
  const [replaces, setReplaces] = useState<string | null>(null);
  const original = record && memoryContent(record);
  const start = initial ?? original;
  const [kind, setKind] = useState<Kind>(start?.kind ?? "fact");
  // Most memories are one sentence. The typed forms agents use stay under More options.
  const [sentence, setSentence] = useState(!start || isSentence(start));
  const [draft, setDraft] = useState(() => fieldDraft(start));
  const [permissions, setPermissions] = useState(emptyPermissions);
  const [replacementId, setReplacementId] = useState("");
  const [tagText, setTagText] = useState(record?.tags.join(", ") ?? "");
  const [dirty, setDirty] = useState(Boolean(initial));
  const [invalid, setInvalid] = useState(false);
  // The revision the draft is based on, and the fields it and a newer one both changed.
  const [base, setBase] = useState(record);
  const [choices, setChoices] = useState<DraftConflict[]>([]);
  if (record && base && record !== base) {
    // The person accepted a newer revision while editing: carry the draft onto it.
    if (mode !== "supersede") {
      const claim = rebaseClaim(memoryContent(base), memoryContent(record), {
        kind,
        fields: draft,
      });
      const mine = tagsDraft(tagText, base);
      const theirs = record.tags.join(", ");
      const tagConflict =
        mine.changed && tagsDraft(theirs, base).changed && tagsDraft(tagText, record).changed;
      setKind(claim.kind);
      setDraft(claim.fields);
      if (
        claim.kind !== "fact" ||
        claim.fields.predicate !== sentenceTitle(claim.fields.value ?? "")
      )
        setSentence(false);
      if (!mine.changed) setTagText(theirs);
      setChoices([
        ...claim.conflicts,
        ...(tagConflict ? [{ field: "tags", label: "Tags", mine: tagText, theirs }] : []),
      ]);
    }
    setBase(record);
  }
  const parsed = contentDraft(kind, draft, original);
  const tagged = [tagText, about].filter((text) => text?.trim()).join(", ");
  const tags = tagsDraft(record || tagged ? tagged : standardTag, record);
  const older = remember && sentence ? correctedBy(draft.value ?? "", known) : undefined;
  const claimUnchanged = parsed.success && JSON.stringify(parsed.data) === JSON.stringify(original);
  const unchanged = mode === "edit" && claimUnchanged && !tags.changed;

  function change(apply: () => void) {
    if (disabled) return;
    setDirty(true);
    onDirty();
    apply();
  }

  /** Sensitive memory never loads at session start, so it is never core. */
  function keepPrivate(on: boolean) {
    setPermissions((now) => ({
      ...now,
      sensitivity: on ? "sensitive" : "standard",
      core: on ? false : now.core,
    }));
  }

  /** Settles a field both versions changed: the person's value, or the newer revision's. */
  function choose(conflict: DraftConflict, theirs: boolean) {
    change(() => {
      setChoices((current) => current.filter((entry) => entry.field !== conflict.field));
      if (!theirs || !record) return;
      if (conflict.field === "tags") setTagText(conflict.theirs);
      else if (conflict.field === "claim") {
        const content = memoryContent(record);
        setKind(content.kind);
        setDraft(fieldDraft(content));
        setSentence(isSentence(content));
      } else setDraft((fields) => ({ ...fields, ...conflict.fields }));
    });
  }

  function submit() {
    if (disabled || !dirty || unchanged || choices.length) return;
    const mutationKey = randomUUID();
    const identity = record
      ? { recordId: record.id, expectedRevision: record.revision, mutationKey }
      : null;
    const input =
      mode === "supersede"
        ? knowledgeLifecycleInputSchema.safeParse({
            ...identity,
            action: "supersede",
            replacementId: replacementId.trim(),
          })
        : parsed.success && tags.tags
          ? claimInput(parsed.data, permissions, tags, mutationKey, identity, !claimUnchanged)
          : undefined;
    if (!input?.success) {
      setInvalid(true);
      onInvalid();
      return;
    }
    setInvalid(false);
    // A sentence changed since the choice may correct something else, or nothing.
    if (replaces && replaces === older?.id) onSave(input.data, replaces);
    else onSave(input.data);
  }

  const typed = kind === "fact" || kind === "preference";
  return layout(
    <>
      {choices.length > 0 && record && (
        <Section title="Choose what to keep">
          {choices.map((conflict) => {
            const label = conflict.label.toLowerCase();
            return (
              <View key={conflict.field}>
                <MemoryNote>
                  {`${conflict.label}\nYours: ${conflict.mine}\nRevision ${record.revision}: ${conflict.theirs}`}
                </MemoryNote>
                <SettingsActionRow
                  label={`Keep my ${label}`}
                  onPress={() => choose(conflict, false)}
                  disabled={disabled}
                />
                <SettingsActionRow
                  label={`Use the current ${label}`}
                  onPress={() => choose(conflict, true)}
                  disabled={disabled}
                />
              </View>
            );
          })}
        </Section>
      )}
      {mode === "supersede" ? (
        <Section title="Replacement">
          <Field
            label="Replacement memory ID"
            value={replacementId}
            onChange={(value) => change(() => setReplacementId(value))}
            disabled={disabled}
          />
        </Section>
      ) : (
        <>
          {remember && (
            <RememberFields
              text={sentence ? (draft.value ?? "") : null}
              onText={(value) => change(() => setDraft(sentenceDraft(value)))}
              about={about}
              onAbout={(tag) => change(() => setAbout(tag))}
              isPrivate={permissions.sensitivity === "sensitive"}
              onPrivate={(on) => change(() => keepPrivate(on))}
              older={older}
              replacing={!!older && replaces === older.id}
              onReplace={(on) => change(() => setReplaces(on && older ? older.id : null))}
              disabled={disabled}
            />
          )}
          {!(remember && sentence) && (
            <Section>
              {sentence && (
                <Field
                  label="What should nohmi remember?"
                  value={draft.value ?? ""}
                  multiline
                  autoFocus={mode === "add"}
                  placeholder="I’m allergic to peanuts."
                  onChange={(value) => change(() => setDraft(sentenceDraft(value)))}
                  disabled={disabled}
                />
              )}
              {!sentence && (
                <>
                  {contentFields[kind].map(({ name, label, choices, multi }) =>
                    choices ? (
                      <MemoryChoice
                        key={name}
                        label={label}
                        value={draft[name] ?? choices[0] ?? ""}
                        choices={choices}
                        onChange={(value) =>
                          change(() => setDraft((fields) => ({ ...fields, [name]: value })))
                        }
                        disabled={disabled}
                      />
                    ) : (
                      <Field
                        key={name}
                        label={label}
                        value={draft[name] ?? ""}
                        multiline={multi}
                        onChange={(value) =>
                          change(() => setDraft((fields) => ({ ...fields, [name]: value })))
                        }
                        disabled={disabled}
                      />
                    ),
                  )}
                  {typed && (
                    <>
                      <MemoryChoice
                        label="Value type"
                        value={draft.valueType ?? "string"}
                        choices={valueTypes}
                        onChange={(value) =>
                          change(() =>
                            setDraft((fields) => ({ ...fields, valueType: value, value: "" })),
                          )
                        }
                        disabled={disabled}
                      />
                      {draft.valueType === "boolean" ? (
                        <ToggleRow
                          label="Value"
                          value={draft.value !== "false"}
                          onChange={(value) =>
                            change(() =>
                              setDraft((fields) => ({ ...fields, value: String(value) })),
                            )
                          }
                          disabled={disabled}
                        />
                      ) : (
                        <Field
                          label="Value"
                          value={draft.value ?? ""}
                          onChange={(value) =>
                            change(() => setDraft((fields) => ({ ...fields, value })))
                          }
                          disabled={disabled}
                          placeholder={draft.valueType === "date" ? "2026-01-31" : undefined}
                        />
                      )}
                    </>
                  )}
                </>
              )}
              {mode === "add" && !remember && (
                <ToggleRow
                  label="Keep private"
                  detail="Marked sensitive, and never loaded at the start of a session."
                  value={permissions.sensitivity === "sensitive"}
                  onChange={(on) => change(() => keepPrivate(on))}
                  disabled={disabled}
                />
              )}
            </Section>
          )}
          <MoreOptions open={!sentence}>
            <Section>
              <MemoryChoice
                label="Memory type"
                value={sentence ? "sentence" : kind}
                choices={["sentence", ...memoryKinds]}
                onChange={(value) =>
                  change(() => {
                    setSentence(value === "sentence");
                    setKind(value === "sentence" ? "fact" : value);
                    setDraft(value === "sentence" ? sentenceDraft("") : fieldDraft());
                  })
                }
                disabled={disabled}
              />
              <Field
                label="Tags"
                value={tagText}
                onChange={(value) => change(() => setTagText(value))}
                disabled={disabled}
                placeholder="family, planning"
              />
            </Section>
            {mode === "add" && (
              <Permissions
                value={permissions}
                change={(value) => change(() => setPermissions(value))}
                disabled={disabled}
              />
            )}
          </MoreOptions>
        </>
      )}
      {invalid && mode !== "supersede" && !tags.tags && (
        <MemoryText>Enter 1 to 8 tags, separated by commas.</MemoryText>
      )}
    </>,
    remember ? (
      <>
        <FormSaveSpace />
        <FootButtons>
          <FootButton
            label="Remember"
            color={t.ink}
            ink={t.canvas}
            disabled={disabled || !dirty || (sentence && !draft.value?.trim())}
            onPress={submit}
          />
        </FootButtons>
      </>
    ) : (
      <>
        <FormSaveSpace />
        <FormSave
          label={mode === "add" ? "Add memory" : "Save changes"}
          disabled={disabled || !dirty || unchanged || choices.length > 0}
          onPress={submit}
        />
      </>
    ),
  );
}

function claimInput(
  content: KnowledgeRecord["content"],
  permissions: PermissionDraft,
  { tags, changed }: ReturnType<typeof tagsDraft>,
  mutationKey: string,
  identity: { recordId: string; expectedRevision: number; mutationKey: string } | null,
  /** The person changed the claim itself. Evidence replaces a record's sources, so an edit
   * that leaves the claim as it was (tags only) sends none and keeps the original sources. */
  claimEdited: boolean,
) {
  const summary = memorySummary(content);
  const wording = `${summary.title}. ${summary.text}`;
  const evidence =
    wording.length <= 2048 && content.kind !== "inference"
      ? [{ type: "statement" as const, wording }]
      : [];
  return identity
    ? knowledgeLifecycleInputSchema.safeParse({
        ...identity,
        action: "revise",
        content,
        ...(claimEdited && evidence.length ? { evidence } : {}),
        ...(changed ? { tags } : {}),
      })
    : knowledgeMutationInputSchema.safeParse({
        mutationKey,
        content,
        scope: { workspace: permissions.workspace },
        tags,
        evidence,
        ...(permissions.purposes.length ? { purposes: permissions.purposes } : {}),
        sensitivity: permissions.sensitivity,
        core: permissions.core,
      });
}
