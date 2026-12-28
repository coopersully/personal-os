import type { FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, TextInput } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { Alert } from "../../components/alert";
import { Action, Actions } from "../../components/forms/form-rows";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { spacing, useTheme } from "../../theme";
import { CurrentTransaction } from "./current-transaction";
import { useFinance } from "./data";
import { appliedTransaction, financeUndo } from "./mutations";
import { FinanceRow } from "./ui";

export function TransactionNotes({ item }: { item: FinanceTransaction }) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [draft, setDraft] = useState<{
    notes: string;
    editRevision: string | undefined;
    revision: string;
    baseNotes: string | null;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  // A category-only change can advance the transaction without changing the note's base.
  // Keep the typed draft, and never silently rebase over somebody else's note edit.
  useEffect(() => {
    setDraft((current) =>
      current &&
      !current.editRevision &&
      current.baseNotes === item.notes &&
      current.revision !== item.updatedAt
        ? { ...current, revision: item.updatedAt }
        : current,
    );
  }, [item.notes, item.updatedAt]);
  const newer =
    !!draft &&
    !!item.editRevision &&
    (draft.editRevision !== item.editRevision || draft.revision !== item.updatedAt);
  async function save() {
    if (!owner || !draft || newer || busy.current || submitted) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Saving note…").loading();
    try {
      const result = await api.updateFinanceTransaction(item.id, {
        notes: draft.notes.trim() || null,
        expectedEditRevision: draft.editRevision,
        expectedTransactionUpdatedAt: draft.revision,
      });
      if (!currentSession() || active.current !== owner) {
        dismissToast(id);
        return;
      }
      const saved = appliedTransaction<FinanceTransaction>(result);
      if (saved) {
        client.setQueryData(["finances", owner, "transaction", item.id], { data: saved });
        setDraft(null);
        const previous = draft.baseNotes;
        if (
          !saved.updatedAt ||
          saved.updatedAt === draft.revision ||
          saved.id !== item.id ||
          (previous !== null && previous.trim() !== previous)
        )
          actionToast("Note updated").success({ id });
        else
          confirmWithUndo(
            "Note updated",
            { id },
            {
              current: currentSession,
              revert: () =>
                financeUndo(async () => {
                  const restored = appliedTransaction<FinanceTransaction>(
                    await api.updateFinanceTransaction(item.id, {
                      notes: previous,
                      expectedTransactionUpdatedAt: saved.updatedAt,
                    }),
                  );
                  if (!currentSession()) return false;
                  void client.invalidateQueries({ queryKey: ["finances", owner] });
                  if (restored?.id === item.id)
                    client.setQueryData(["finances", owner, "transaction", item.id], {
                      data: restored,
                    });
                  return restored?.id === item.id && restored.notes === previous;
                }),
            },
          );
        void client.invalidateQueries({ queryKey: ["finances", owner] });
      } else {
        setSubmitted(true);
        actionToast("Note submitted").info({
          id,
          description: "It waits for review; the note hasn’t changed.",
        });
      }
    } catch {
      if (currentSession() && active.current === owner) {
        void client.invalidateQueries({ queryKey: ["finances", owner, "transaction", item.id] });
        actionToast("Couldn’t save note").error({
          id,
          description: "Your note is still here. Check the transaction before retrying.",
        });
      } else dismissToast(id);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }
  // Nothing to lose: the note is already submitted or matches what is saved.
  const unchanged = submitted || (draft ? (draft.notes.trim() || null) === item.notes : true);
  return (
    <>
      <FinanceRow
        centered
        title="Notes"
        value={draft ? "Editing" : item.notes ? "Added" : "Add a note"}
        icon="edit"
        onPress={
          draft
            ? undefined
            : () =>
                setDraft({
                  notes: item.notes ?? "",
                  editRevision: item.editRevision,
                  revision: item.updatedAt,
                  baseNotes: item.notes,
                })
        }
      />
      {draft ? (
        <SettingsAccentProvider workspace="finances">
          {newer && !submitted && (
            <CurrentTransaction
              record={item}
              pending={pending}
              accept={() =>
                setDraft({
                  ...draft,
                  baseNotes: item.notes,
                  revision: item.updatedAt,
                  editRevision: item.editRevision,
                })
              }
            />
          )}
          <TextInput
            accessibilityLabel="Transaction note"
            multiline
            maxLength={4000}
            value={draft.notes}
            onChangeText={(notes) => setDraft({ ...draft, notes })}
            editable={!pending && !submitted}
            placeholder="Birthday gift for Maya."
            placeholderTextColor={t.secondary}
            style={{
              color: t.ink,
              fontSize: 17,
              minHeight: 88,
              padding: 0,
              textAlignVertical: "top",
            }}
          />
          <Actions inset={false}>
            <Action
              label={unchanged ? "Close" : "Cancel"}
              disabled={pending}
              onPress={() => {
                const close = () => {
                  setDraft(null);
                  setSubmitted(false);
                };
                if (!unchanged)
                  Alert.alert("Discard note changes?", "Your unsaved note will be lost.", [
                    { text: "Keep editing", style: "cancel" },
                    { text: "Discard", style: "destructive", onPress: close },
                  ]);
                else close();
              }}
            />
            <Action
              label="Save"
              accessibilityLabel="Save note"
              disabled={
                pending || submitted || newer || (draft.notes.trim() || null) === item.notes
              }
              onPress={() => void save()}
            />
          </Actions>
        </SettingsAccentProvider>
      ) : item.notes ? (
        <Text
          style={{ color: t.secondary, fontSize: 15, lineHeight: 21, paddingBottom: spacing.md }}
        >
          {item.notes}
        </Text>
      ) : null}
    </>
  );
}
