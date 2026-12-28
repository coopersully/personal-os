import {
  type KnowledgeLifecycleInput,
  type KnowledgeMutationResult,
  type KnowledgeRecord,
  type KnowledgeSource,
  knowledgeStatement,
  knowledgeTrashRetentionMs,
  knowledgeWorkspaceSchema,
} from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { Stack } from "expo-router";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Body, Facts, Heading } from "../../components/detail-content";
import {
  editorActionsOptions,
  editorDismissOptions,
  stackChromeOptions,
} from "../../components/editor-header";
import { hasPictures } from "../../components/picture-chrome";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { confirmDiscard, Section, ToggleRow } from "../goals/controls";
import { SettingsActionRow } from "../settings/settings-row";
import {
  detailsOf,
  type Feedback,
  type MemoryAccess,
  type MemoryApi,
  readMemory,
  statusOf,
  useMemoryCommands,
  useMemoryResource,
} from "./authority";
import {
  MemoryBody,
  MemoryChoice,
  MemoryNote,
  MemoryReadState,
  MemoryText,
  plainHeader,
} from "./controls";
import { type EditMode, MemoryEditor } from "./editor";
import { MemoryFoot, MemoryGlance } from "./glance";
import { MemoryPage } from "./page";
import {
  linkedMemoryIds,
  memoryClaimFields,
  memoryContent,
  memoryDate,
  memoryFreshness,
  memoryLabel,
  memoryLabels,
  memoryStatement,
  memoryStatus,
  memorySummary,
} from "./presentation";
import { confirmDeleteNow, confirmTrash, TrashedMemory } from "./trash";

/** What a memory is called in a sentence or a link: on iPhone, the memory itself. */
const memoryName = (record: KnowledgeRecord) =>
  hasPictures ? memoryStatement(record) : memorySummary(memoryContent(record)).title;

/** The handler native back runs while a memory is open; the screen owns the gesture. */
export type BackHandler = RefObject<(() => void) | undefined>;
type Props = {
  api: MemoryApi;
  access: MemoryAccess;
  id: string;
  close: () => void;
  open: (id: string) => void;
  /**
   * Reloads the visit, then shows this memory, or the list when none is given. With `edit`, the
   * memory opens in its editor, starting from that content.
   */
  changed: (id?: string, edit?: KnowledgeRecord["content"]) => void;
  retain: (id: string, feedback: Feedback) => void;
  back: BackHandler;
  /** iPhone keeps a memory's settings and evidence on a page of their own; whether it is open. */
  more?: boolean | undefined;
  onMore: (shown: boolean) => void;
  /** Opens the memory in its editor as it is, for Correct it on its row. */
  editing?: boolean | undefined;
  /** Opens the memory in its editor, starting from this content (an agent's proposal). */
  edit?: KnowledgeRecord["content"];
};
/** A rejection explained in the person's terms; it is reported as is and never retried. */
class Explained extends Error {}
type ActionBody = KnowledgeLifecycleInput extends infer T
  ? T extends KnowledgeLifecycleInput
    ? Omit<T, "mutationKey">
    : never
  : never;
const sensitivityLabels = { standard: "Standard", sensitive: "Sensitive" };

function scopeFields(record: KnowledgeRecord) {
  return [
    {
      label: "Workspace",
      value: record.scope.workspace ? memoryLabel(record.scope.workspace) : "All workspaces",
    },
    {
      label: "Uses",
      value: record.purposes.length ? record.purposes.map(memoryLabel).join(", ") : "Every use",
    },
  ];
}

function ClaimFacts({ record }: { record: KnowledgeRecord }) {
  return (
    <Facts
      facts={[
        ...memoryClaimFields(memoryContent(record)).map(([label, value]) => ({ label, value })),
        ...scopeFields(record),
      ]}
    />
  );
}

function savedBy(author: KnowledgeRecord["author"]) {
  return author.actorType === "user" ? "You" : `An agent (${author.actorId})`;
}

function sourceReference(source: KnowledgeSource) {
  const evidence = source.evidence;
  switch (evidence.type) {
    case "statement":
      return [
        evidence.wording,
        evidence.sessionRef && `Session ${evidence.sessionRef}`,
        evidence.messageRef && `Message ${evidence.messageRef}`,
      ]
        .filter(Boolean)
        .join("\n");
    case "observation":
      return evidence.reference;
    case "domain_record":
      return `${memoryLabel(evidence.domain)} ${evidence.id} · revision ${evidence.revision}`;
    case "signed_inbound_message":
      return evidence.id;
  }
}

function RecordFacts({ record }: { record: KnowledgeRecord }) {
  return (
    <>
      <ClaimFacts record={record} />
      <Facts
        facts={[
          { label: "Tags", value: record.tags.map((tag) => `#${tag}`).join(" ") || "None" },
          { label: "Saved by", value: savedBy(record.author) },
          { label: "Added", value: memoryDate(record.createdAt) },
          ...(record.lastConfirmedAt
            ? [{ label: "Confirmed by you", value: memoryDate(record.lastConfirmedAt) }]
            : []),
          ...(record.validFrom
            ? [{ label: "Valid from", value: memoryDate(record.validFrom) }]
            : []),
          ...(record.validUntil
            ? [{ label: "Valid until", value: memoryDate(record.validUntil) }]
            : []),
          { label: "Revision", value: String(record.revision) },
        ]}
      />
      {record.sources.length ? (
        <Section title="Sources">
          {record.sources.map((source) => (
            <MemoryNote key={source.id}>
              {`${memoryLabel(source.classification)}\n${
                source.availability === "unavailable"
                  ? "Source unavailable"
                  : sourceReference(source)
              }`}
            </MemoryNote>
          ))}
        </Section>
      ) : (
        !record.evidenceAvailable && <MemoryText>Supporting evidence is unavailable.</MemoryText>
      )}
    </>
  );
}

const detailTitle = hasPictures ? "Memory" : "Memory details";

export function MemoryDetail(props: Props) {
  const { api, access, id, close, back } = props;
  const load = useCallback(
    (signal: AbortSignal) => readMemory(access, signal, () => api.getKnowledge({ id })),
    [access, api, id],
  );
  const detail = useMemoryResource(load);
  const record = detail.value;
  useLayoutEffect(() => {
    if (!record || "state" in record) back.current = close;
  });
  if (record && !("state" in record))
    return (
      <RecordSession
        key={JSON.stringify(record)}
        {...props}
        record={record}
        refresh={detail.refresh}
      />
    );
  return (
    <MemoryPage title={detailTitle} onBack={close}>
      <MemoryBody>
        <MemoryReadState
          {...detail}
          label="memory"
          retry={() =>
            void detail.reload().catch(() => actionToast("Couldn’t load this memory.").error())
          }
        />
        {record && (
          <MemoryText>This memory was deleted, so there is nothing left to show.</MemoryText>
        )}
      </MemoryBody>
    </MemoryPage>
  );
}

type Linked = { id: string; title: string };
function useLinkedMemories(api: MemoryApi, access: MemoryAccess, record: KnowledgeRecord) {
  const ids = linkedMemoryIds(record).join(",");
  const load = useCallback(
    (signal: AbortSignal) =>
      readMemory(access, signal, () =>
        Promise.all(
          (ids ? ids.split(",") : []).map((id) =>
            api.getKnowledge({ id }).then(
              (result): Linked => ({
                id,
                title: "state" in result ? "A deleted memory" : memoryName(result),
              }),
              (): Linked => ({ id, title: "A memory you can’t open" }),
            ),
          ),
        ),
      ),
    [access, api, ids],
  );
  return useMemoryResource(load);
}

/** The one memory a pending proposal would change, read so the person compares and settles
 * against its current revision. A proposal that names no single memory reads nothing. */
function useProposalTarget(api: MemoryApi, access: MemoryAccess, targetId: string | null) {
  const load = useCallback(
    (signal: AbortSignal) =>
      targetId
        ? readMemory(access, signal, () => api.getKnowledge({ id: targetId }))
        : Promise.resolve(undefined),
    [access, api, targetId],
  );
  return useMemoryResource(load);
}

function RecordSession({
  api,
  access,
  record,
  close,
  open,
  changed,
  retain,
  back,
  edit,
  editing = false,
  more = false,
  onMore,
  refresh,
}: Props & {
  record: KnowledgeRecord;
  refresh: (accept?: () => boolean) => Promise<unknown>;
}) {
  const id = record.id;
  const t = useTheme();
  const commands = useMemoryCommands(access.capture, access.recover);
  const [mode, setMode] = useState<"detail" | EditMode>(edit || editing ? "edit" : "detail");
  const [seed, setSeed] = useState(edit);
  const [dirty, setDirty] = useState(Boolean(edit));
  const [history, setHistory] = useState(false);
  const [baseline, setBaseline] = useState(record);
  const [conflict, setConflict] = useState<KnowledgeLifecycleInput>();
  const [reviewed, setReviewed] = useState<KnowledgeRecord>();
  const linked = useLinkedMemories(api, access, record);
  const target = useProposalTarget(
    api,
    access,
    !baseline.trashedAt && baseline.status === "proposed" ? baseline.proposalTargetId : null,
  );
  const identity = { recordId: id, expectedRevision: baseline.revision };

  function exitEdit() {
    setDirty(false);
    setSeed(undefined);
    setMode("detail");
    setConflict(undefined);
    setReviewed(undefined);
  }
  function leave() {
    // Leaving during a write fences it: its result no longer reaches this screen.
    if (mode === "detail" && more) onMore(false);
    else if (commands.busy || mode === "detail") close();
    else if (dirty) confirmDiscard(exitEdit);
    else exitEdit();
  }
  // A refresh that lands once editing or a write has started would remount this memory and
  // drop the draft or the write's outcome, so it applies only while the detail is still idle.
  const reading = useRef(mode === "detail");
  useLayoutEffect(() => {
    back.current = leave;
    reading.current = mode === "detail";
  });
  const idle = () => reading.current && !commands.running();

  function update(
    body: ActionBody,
    {
      loading,
      success,
      next = (result) => {
        changed(result.outcome === "readable" ? id : undefined);
      },
      stale = "This memory changed. Showing the latest version.",
      explain,
      reread,
    }: {
      loading: string;
      success: string | ((result: KnowledgeMutationResult) => string);
      /** Shows what follows the change: this memory by default, or the list once it is gone. */
      next?: (result: KnowledgeMutationResult) => void;
      stale?: string;
      /** Names a rejection precisely, such as the memories that block a restore. */
      explain?: (error: unknown) => Promise<string | undefined>;
      /** Re-reads another memory the write was checked against, such as a proposal's target. */
      reread?: () => void;
    },
  ) {
    const input = { ...body, mutationKey: randomUUID() } as KnowledgeLifecycleInput;
    const editing = mode !== "detail";
    void commands.run({
      loading,
      failure: "Couldn’t confirm this change. Check the memory before trying again.",
      request: async () => {
        try {
          return await api.updateKnowledge(input);
        } catch (error) {
          const reason = await explain?.(error);
          throw reason ? new Explained(reason) : error;
        }
      },
      complete: (result) => {
        next(result);
        const leaves = body.action === "trash" || body.action === "delete_now";
        if (!leaves && result.outcome !== "readable")
          return { message: "This memory is unavailable." };
        return { message: typeof success === "string" ? success : success(result) };
      },
      rejected: (error) => {
        if (error instanceof Explained) return error.message;
        const status = statusOf(error);
        // Only a stale revision carries the current record; the person reviews it before saving.
        if (status === 409 && editing && "current" in detailsOf(error)) {
          setConflict(input);
          setReviewed(undefined);
          return "Memory changed. Review the latest revision.";
        }
        // Any other refusal of an edit, such as a replacement that leads back to this memory,
        // keeps the draft open as it is: reloading would not change the answer.
        if (status === 409 && editing)
          return body.action === "supersede"
            ? "That replacement leads back to this memory. Choose a different one."
            : "This memory can’t take that change. Check it and try again.";
        if (status === 409) {
          changed(id);
          reread?.();
          return stale;
        }
        if (status === 401 || status === 403 || status === 404) changed();
        return undefined;
      },
      retain,
    });
  }

  /** Restore refuses while a memory this one came from is in Trash or deleted, or once Trash
   * retention has ended. Each says so; nothing changed, so nothing reloads. */
  async function restoreConflict(error: unknown) {
    if (statusOf(error) !== 409) return;
    const { blockedBy, trashGroupId } = detailsOf(error);
    if (Array.isArray(blockedBy) && blockedBy.length) {
      const blockers = await Promise.all(
        blockedBy.map((blocker) =>
          api.getKnowledge({ id: String(blocker) }).then(
            (result) => ("state" in result ? null : `“${memoryName(result)}”`),
            () => "a memory you can’t open",
          ),
        ),
      );
      if (blockers.includes(null))
        return "A memory this one came from was deleted, so it can’t be restored.";
      return `Restore ${blockers.join(", ")} first. This memory came from ${
        blockers.length === 1 ? "it" : "them"
      }.`;
    }
    if (typeof trashGroupId === "string")
      return "This memory moved to Trash with another memory. Restore that one instead.";
    const trashedAt = baseline.trashedAt;
    if (trashedAt && Date.now() - Date.parse(trashedAt) > knowledgeTrashRetentionMs)
      return "This memory has been in Trash too long to restore.";
  }

  function reviewLatest() {
    void commands.run({
      loading: "Loading the latest memory…",
      failure: "Couldn’t load the latest memory.",
      request: () => api.getKnowledge({ id }),
      complete: (result) => {
        // Deleted for good since the edit began: nothing is left to review or save over.
        if ("state" in result) {
          changed();
          return { message: "This memory was deleted.", tone: "error" };
        }
        setReviewed(result);
        return { message: "Latest revision loaded.", tone: "info" };
      },
      rejected: (error) => {
        if (statusOf(error) !== 404) return undefined;
        changed();
        return "This memory is no longer available.";
      },
      retain,
    });
  }

  const summary = memorySummary(memoryContent(baseline));
  const disabled = commands.busy || Boolean(conflict);

  if (mode !== "detail") {
    const recovery = conflict && (
      <Section title="Review concurrent changes">
        <MemoryNote>{`You edited revision ${conflict.expectedRevision}.`}</MemoryNote>
        {reviewed && (
          <View style={{ paddingHorizontal: 16 }}>
            <Heading>{`Current revision ${reviewed.revision}`}</Heading>
            <ClaimFacts record={reviewed} />
          </View>
        )}
        {reviewed ? (
          <SettingsActionRow
            label="Use this revision"
            onPress={() => {
              setBaseline(reviewed);
              setConflict(undefined);
              setReviewed(undefined);
            }}
            disabled={commands.busy}
          />
        ) : (
          <SettingsActionRow
            label="Load current revision"
            onPress={reviewLatest}
            disabled={commands.busy}
          />
        )}
      </Section>
    );
    return (
      <>
        <Stack.Screen
          options={{
            ...stackChromeOptions(t),
            title: mode === "edit" ? "Edit memory" : "Replace memory",
            ...plainHeader,
            headerShown: true,
            ...editorDismissOptions({ label: dirty ? "Cancel" : "Close", onPress: leave }),
          }}
        />
        <MemoryEditor
          mode={mode}
          record={baseline}
          initial={seed}
          disabled={disabled}
          onDirty={() => setDirty(true)}
          onSave={(input) => {
            if (!("action" in input)) return;
            const { mutationKey: _key, ...body } = input;
            update(body as ActionBody, {
              loading: input.action === "revise" ? "Saving memory…" : "Replacing memory…",
              success: input.action === "revise" ? "Memory saved." : "Memory replaced.",
            });
          }}
          onInvalid={() => actionToast("Check the memory fields and try again.").error()}
          layout={(fields, save) => (
            <MemoryBody save={save}>
              {seed && (
                <MemoryNote>
                  The agent’s wording is filled in. Your version stays as it was until you save.
                </MemoryNote>
              )}
              {recovery}
              {fields}
            </MemoryBody>
          )}
        />
      </>
    );
  }

  const trashedAt = baseline.trashedAt;
  const proposal = !trashedAt && baseline.status === "proposed";
  const live = !trashedAt && !proposal && baseline.status !== "superseded";
  const archived = baseline.status === "archived";
  const disputed = baseline.status === "disputed";
  const links = linked.value ?? [];
  /** The record a resolved proposal was retired in favor of: the one it proposed to change.
   * Conflict IDs also list other memories for the same claim, so they never name it. */
  const kept = (result: KnowledgeMutationResult) =>
    result.outcome === "readable" ? (result.record.supersededBy ?? undefined) : undefined;
  /** The memory this proposal would change, once read; a deleted one leaves nothing to settle. */
  const mine = target.value && !("state" in target.value) ? target.value : undefined;
  /** Settles the proposal against the revision of the person's memory shown on screen. When
   * either changed meanwhile, both are read again and the person chooses again. */
  function resolve(
    keep: "current" | "proposed",
    options: Omit<Parameters<typeof update>[1], "stale" | "reread">,
  ) {
    if (!mine) return;
    update(
      { action: "resolve_conflict", ...identity, keep, expectedTargetRevision: mine.revision },
      {
        ...options,
        stale: "Your memory or this proposal changed. Compare them again before choosing.",
        reread: () => void target.reload().catch(() => {}),
      },
    );
  }
  // Core memory loads at session start for agents: never a sensitive or blocked memory, even
  // one still marked core. That one can be taken out of core, never put in. A revise also
  // settles a dispute, so a disputed memory is confirmed or edited first.
  const coreIneligible =
    baseline.agentAccess === "blocked"
      ? "Agents can’t use this memory, so it never loads at session start."
      : baseline.sensitivity === "sensitive"
        ? "Sensitive memories never load at session start."
        : undefined;
  const coreLock = disputed
    ? "Settle the dispute first: confirm or edit this memory."
    : baseline.core
      ? undefined
      : coreIneligible;
  const actions: RowAction[] = [];
  if (live) {
    actions.push({
      id: "edit",
      label: "Edit memory",
      icon: "edit",
      onPress: () => setMode("edit"),
      disabled,
    });
    if (!archived && (!baseline.ownerHeld || disputed))
      actions.push({
        id: "confirm",
        label: "Confirm memory",
        icon: "check",
        onPress: () =>
          update(
            { action: "confirm", ...identity },
            { loading: "Confirming memory…", success: "Memory confirmed." },
          ),
        disabled,
      });
    if (baseline.status === "active")
      actions.push({
        id: "dispute",
        label: "Dispute memory",
        icon: "cancel",
        onPress: () =>
          update(
            { action: "dispute", ...identity },
            { loading: "Disputing memory…", success: "Memory disputed." },
          ),
        disabled,
      });
    if (!archived)
      actions.push({
        id: "replace",
        label: "Replace with another memory",
        icon: "views",
        onPress: () => setMode("supersede"),
        disabled,
      });
    actions.push({
      id: "archive",
      label: archived ? "Unarchive memory" : "Archive memory",
      icon: "archive",
      onPress: () =>
        update(
          archived ? { action: "unarchive", ...identity } : { action: "archive", ...identity },
          {
            loading: archived ? "Unarchiving memory…" : "Archiving memory…",
            success: archived ? "Memory unarchived." : "Memory archived.",
          },
        ),
      disabled,
    });
  }
  if (!trashedAt && !proposal)
    actions.push({
      id: "trash",
      label: "Move to Trash",
      icon: "trash",
      destructive: true,
      onPress: () =>
        confirmTrash(
          memoryName(baseline),
          linked.value
            ? links.map((link) => link.title)
            : linkedMemoryIds(baseline).map((linkedId) => `Memory ${linkedId}`),
          () =>
            update(
              { action: "trash", ...identity },
              { loading: "Moving to Trash…", success: "Moved to Trash.", next: () => changed() },
            ),
        ),
      disabled,
    });
  // A refresh remounts this memory, so it waits for a running action to report first.
  const reread = () => (commands.busy ? Promise.resolve() : refresh(idle));
  const settle = (
    <>
      {trashedAt && (
        <TrashedMemory
          record={baseline}
          trashedAt={trashedAt}
          groupId={baseline.trashGroupId ?? id}
          disabled={commands.busy}
          open={open}
          restore={() =>
            update(
              { action: "restore", ...identity },
              {
                loading: "Restoring memory…",
                success: "Memory restored.",
                explain: restoreConflict,
              },
            )
          }
          deleteNow={() => {
            const expectedTrashVersion = baseline.trashVersion;
            if (expectedTrashVersion === undefined) return;
            confirmDeleteNow(memoryName(baseline), () =>
              update(
                { action: "delete_now", ...identity, expectedTrashVersion },
                {
                  loading: "Deleting memory…",
                  success: "Memory deleted.",
                  next: () => changed(),
                  stale: "This memory changed in Trash. Review it before deleting.",
                },
              ),
            );
          }}
        />
      )}
      {proposal && (
        <Section title="Agent’s proposal">
          <MemoryNote>
            An agent proposed this change to a memory you hold. Your version stays in use until you
            choose.
          </MemoryNote>
          {!baseline.proposalTargetId ? (
            <MemoryNote>
              This proposal doesn’t name one memory to change, so it can’t be settled.
            </MemoryNote>
          ) : target.value && "state" in target.value ? (
            <MemoryNote>
              The memory this would change was deleted, so this proposal can’t be settled.
            </MemoryNote>
          ) : !mine ? (
            <MemoryReadState
              {...target}
              label="memory this would change"
              retry={() =>
                void target.reload().catch(() => actionToast("Couldn’t load your memory.").error())
              }
            />
          ) : (
            <>
              <SettingsActionRow
                label="Keep mine"
                icon="check"
                onPress={() =>
                  resolve("current", {
                    loading: "Keeping your version…",
                    success: "Kept your version.",
                    next: (result) => changed(kept(result)),
                  })
                }
                disabled={disabled}
              />
              {/* A superseded memory can still be kept, which retires the proposal, but it can
                  no longer take the agent's content or be edited. */}
              {mine.status !== "superseded" && (
                <>
                  <SettingsActionRow
                    label="Take the agent’s"
                    icon="agent"
                    onPress={() =>
                      resolve("proposed", {
                        loading: "Taking the agent’s version…",
                        success: "Took the agent’s version.",
                      })
                    }
                    disabled={disabled}
                  />
                  <SettingsActionRow
                    label="Edit and keep mine"
                    icon="edit"
                    onPress={() =>
                      // Settles the conflict for your version, then edits it from the agent's
                      // wording.
                      resolve("current", {
                        loading: "Keeping your version…",
                        success: (result) =>
                          kept(result)
                            ? "Kept your version. Edit it with the agent’s wording."
                            : "Kept your version.",
                        next: (result) => {
                          const keptId = kept(result);
                          changed(keptId, keptId ? memoryContent(baseline) : undefined);
                        },
                      })
                    }
                    disabled={disabled}
                  />
                </>
              )}
            </>
          )}
        </Section>
      )}
      {live && baseline.conflictRecordIds.length > 0 && (
        <Section title="Conflicts">
          {baseline.conflictRecordIds.map((conflictId) => (
            <SettingsActionRow
              key={conflictId}
              label="Review conflicting memory"
              icon="agent"
              onPress={() => open(conflictId)}
              disabled={commands.busy}
            />
          ))}
        </Section>
      )}
      {baseline.supersededBy && (
        <SettingsActionRow
          label="Open replacement memory"
          onPress={() => {
            if (baseline.supersededBy) open(baseline.supersededBy);
          }}
          disabled={commands.busy}
        />
      )}
    </>
  );
  const details = (
    <>
      {live && (
        <Section title="Access">
          <ToggleRow
            label="Core memory"
            detail={coreLock ?? coreIneligible ?? "Agents load it at the start of every session."}
            value={baseline.core}
            onChange={(core) =>
              update(
                { action: "revise", ...identity, content: memoryContent(baseline), core },
                {
                  loading: "Updating memory…",
                  success: core ? "Added to core memory." : "Removed from core memory.",
                },
              )
            }
            disabled={disabled || Boolean(coreLock)}
          />
          <ToggleRow
            label="Agents can use this"
            detail="When off, no agent can see this memory."
            value={baseline.agentAccess === "allowed"}
            onChange={(allowed) =>
              update(
                { action: "set_access", ...identity, agentAccess: allowed ? "allowed" : "blocked" },
                {
                  loading: "Updating agent access…",
                  success: allowed ? "Agents can use this memory." : "Hidden from agents.",
                },
              )
            }
            disabled={disabled}
          />
          <MemoryChoice
            label="Sensitivity"
            value={baseline.sensitivity}
            choices={["standard", "sensitive"]}
            labels={sensitivityLabels}
            onChange={(sensitivity) =>
              update(
                { action: "set_sensitivity", ...identity, sensitivity },
                {
                  loading: "Updating sensitivity…",
                  success: sensitivity === "sensitive" ? "Marked sensitive." : "Marked standard.",
                },
              )
            }
            disabled={disabled}
          />
          <MemoryChoice
            label="Workspace"
            value={baseline.scope.workspace ?? ""}
            choices={["", ...knowledgeWorkspaceSchema.options]}
            labels={{ "": "All workspaces" }}
            onChange={(workspace) =>
              update(
                // Narrowing from every workspace is a restriction; anything else widens.
                baseline.scope.workspace === null && workspace
                  ? { action: "restrict", ...identity, workspace }
                  : { action: "widen", ...identity, workspace: workspace || null },
                { loading: "Updating workspace…", success: "Workspace updated." },
              )
            }
            disabled={disabled}
          />
        </Section>
      )}
      <RecordFacts record={baseline} />
      {links.length > 0 && (
        <Section title="Linked memories">
          {links.map((link) => (
            <SettingsActionRow
              key={link.id}
              label={link.title}
              onPress={() => open(link.id)}
              disabled={commands.busy}
            />
          ))}
        </Section>
      )}
      <SettingsActionRow
        label={history ? "Hide revision history" : "Revision history"}
        icon="history"
        onPress={() => setHistory(!history)}
        disabled={commands.busy}
      />
      {history && <History api={api} access={access} id={id} />}
    </>
  );
  if (!hasPictures)
    return (
      <MemoryBody onRefresh={reread}>
        <Stack.Screen
          options={{
            title: detailTitle,
            ...plainHeader,
            ...editorActionsOptions("Memory actions", actions, t),
          }}
        />
        <View>
          <Heading>{summary.title}</Heading>
          {summary.text !== summary.title && <Body>{summary.text}</Body>}
          <Body>
            {[...memoryLabels(baseline), memoryStatus(baseline), memoryFreshness(baseline)]
              .filter(Boolean)
              .join(" · ")}
          </Body>
        </View>
        {settle}
        {details}
      </MemoryBody>
    );
  if (more)
    return (
      <MemoryPage title="Details and access" onBack={leave}>
        <MemoryBody onRefresh={reread}>{details}</MemoryBody>
      </MemoryPage>
    );
  const act = (wanted: string) => actions.find((action) => action.id === wanted)?.onPress;
  // The page's own buttons already do these.
  const onPage = ["edit", "confirm", "trash"];
  return (
    <MemoryPage
      title={detailTitle}
      onBack={leave}
      menu={[
        { id: "more", label: "Details and access", icon: "settings", onPress: () => onMore(true) },
        ...actions.filter((action) => !onPage.includes(action.id)),
      ]}
    >
      <MemoryBody
        onRefresh={reread}
        save={<MemoryFoot disabled={disabled} onCorrect={act("edit")} onConfirm={act("confirm")} />}
      >
        <MemoryGlance
          {...{ api, access, open, disabled }}
          record={baseline}
          statement={knowledgeStatement(
            memoryContent(baseline),
            (linkedId) => links.find((link) => link.id === linkedId.toLowerCase())?.title,
          )}
          onForget={act("trash")}
        >
          {settle}
        </MemoryGlance>
      </MemoryBody>
    </MemoryPage>
  );
}

function History({ api, access, id }: Pick<Props, "api" | "access" | "id">) {
  const load = useCallback(
    (signal: AbortSignal) =>
      readMemory(access, signal, () => api.getKnowledgeHistory({ recordId: id }), {
        epoch: (page) => page.epoch,
      }),
    [access, api, id],
  );
  const initial = useMemoryResource(load);
  const [pages, setPages] = useState<Awaited<ReturnType<MemoryApi["getKnowledgeHistory"]>>[]>([]);
  const commands = useMemoryCommands(access.capture, access.recover);
  const cursor = (pages.at(-1) ?? initial.value)?.nextCursor;
  return (
    <View style={{ gap: 16 }}>
      <MemoryReadState
        {...initial}
        label="revision history"
        retry={() =>
          void initial.reload().catch(() => actionToast("Couldn’t load revision history.").error())
        }
      />
      {initial.value &&
        [initial.value, ...pages]
          .flatMap((page) => page.items)
          .map((item) => (
            <View key={item.revision}>
              <Heading>{`Revision ${item.revision}`}</Heading>
              <Body>
                {[
                  // No date: createdAt is when the memory was added, the same on every revision.
                  memorySummary(memoryContent(item)).text,
                  savedBy(item.author),
                ].join(" · ")}
              </Body>
              <ClaimFacts record={item} />
            </View>
          ))}
      {cursor && (
        <SettingsActionRow
          label="Load older revisions"
          disabled={commands.busy}
          onPress={() =>
            void commands.run({
              loading: "Loading older revisions…",
              failure: "Couldn’t load older revisions.",
              cursor: true,
              request: () => api.getKnowledgeHistory({ recordId: id, cursor }),
              complete: (result) => {
                if (!access.observe(result)) return;
                setPages((previous) => [...previous, result]);
                return { message: "Older revisions loaded.", tone: "info" };
              },
            })
          }
        />
      )}
    </View>
  );
}
