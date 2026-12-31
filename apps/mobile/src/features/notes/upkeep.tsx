import type { NoteUpkeep, NoteUpkeepItem } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { FoldTitle, useFold } from "../../components/fold";
import { relativeTime } from "../../components/when";
import { ownReason } from "../../lib/plain-reason";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { PairPicture, ThingPicture } from "../decisions/decision-pictures";
import { DecisionStack, decideOwn, type OwnDecision } from "../decisions/decision-stack";
import { undoOutcome } from "../decisions/undo-outcome";
import { PageRow, RowButton, RowGroup, SectionTitle } from "../tasks/page-parts";
import { Action } from "../tasks/ui";
import { openNote } from "./open";

const SHOWN = 20;
const key = (owner: string | undefined) => ["notes", "upkeep", owner] as const;

/** What the Notes agent asks, and what it did. It works at night, so this is read rarely. */
export function useNoteUpkeep(enabled = true) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: key(owner),
    queryFn: () => session.api().getNoteUpkeep(),
    enabled: enabled && !!owner,
    refetchInterval: useShownInterval(10 * 60_000),
    // Notes works without it, so a failed read says nothing.
    meta: { scopedReadFeedback: true },
  });
}
/** Every list, page and question may have changed. */
function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["notes"] });
}

function picture({ kind, pages }: NoteUpkeepItem) {
  if (kind === "merge")
    return (
      <PairPicture
        items={pages.map(({ id, title }, index) => ({
          key: id,
          title,
          sub: index ? "Goes in" : "Stays",
        }))}
      />
    );
  const [first, ...others] = pages;
  return (
    <ThingPicture
      icon="note"
      workspace="notes"
      title={first?.title ?? "Pages"}
      sub={others.length ? `and ${others.map(({ title }) => title).join(", ")}` : null}
    />
  );
}
/** What each answer does, in the words of docs/design/decisions.md. */
const words = {
  group: {
    yesLabel: "Put together",
    noLabel: "Leave apart",
    effect: "The pages keep every word and move into it.",
    yes: "Pages put together",
    no: "Pages left apart",
  },
  merge: {
    yesLabel: "Combine pages",
    noLabel: "Keep both",
    effect: "The one that stays gets every word. The other goes to Trash.",
    yes: "Pages combined",
    no: "Both pages kept",
  },
};

/** The Notes agent's questions, for the stack in Notes and the one on Today. */
export function useNoteQuestions(upkeep: NoteUpkeep | undefined): OwnDecision[] {
  const { session } = useAuth();
  const refresh = useRefresh();
  return (upkeep?.questions ?? []).flatMap((item) => {
    if (item.kind !== "group" && item.kind !== "merge") return [];
    const { yes, no, ...labels } = words[item.kind];
    return [
      {
        key: `note:${item.id}`,
        workspace: "notes",
        question: item.text,
        reason: item.reason,
        picture: picture(item),
        ...labels,
        decide: async (side) => {
          try {
            await session.api().answerNoteUpkeep(item.id, side === "yes");
          } catch (error) {
            const status = (error as { status?: number }).status;
            if (status !== 409 && status !== 404) throw error;
            void refresh();
            return { outcome: "stale" };
          }
          void refresh();
          return {
            outcome: "applied",
            title: side === "yes" ? yes : no,
            undo: async () => {
              try {
                await session.api().undoNoteUpkeep(item.id);
                return "undone";
              } catch (error) {
                return undoOutcome(error);
              } finally {
                void refresh();
              }
            },
          };
        },
      },
    ];
  });
}

export function NoteDecisions({ upkeep }: { upkeep: NoteUpkeep | undefined }) {
  const decisions = useNoteQuestions(upkeep);
  return (
    <>
      {decisions.length > 0 && <SectionTitle title="Decisions" />}
      {/* Kept while empty, so the last answer's Undo still works. */}
      <DecisionStack decisions={decisions} decide={decideOwn} />
    </>
  );
}

/** What the agent did by itself, folded to one line, each with Undo. */
export function TidiedPages({ upkeep }: { upkeep: NoteUpkeep | undefined }) {
  const { session } = useAuth();
  const refresh = useRefresh();
  const fold = useFold("personal-os.notes.tidied-open.v1");
  const [undoing, setUndoing] = useState<string | null>(null);
  const [shown, setShown] = useState(SHOWN);
  const done = upkeep?.done ?? [];
  if (!done.length) return null;
  const undo = async (item: NoteUpkeepItem) => {
    setUndoing(item.id);
    try {
      await session.api().undoNoteUpkeep(item.id);
    } catch (error) {
      actionToast("Couldn’t undo").error(ownReason(error));
    }
    // The row leaving is what says it worked.
    await refresh();
    setUndoing(null);
  };
  return (
    <View style={{ gap: 10, marginBottom: 12 }}>
      <FoldTitle title="Tidied by your agent" aside={String(done.length)} fold={fold} />
      {fold.open && (
        <RowGroup plain>
          {done.slice(0, shown).map((item) => {
            const page = item.pages[0];
            return (
              <PageRow
                key={item.id}
                title={item.kind === "title" || !page ? item.text : page.title}
                detail={`${item.kind === "title" ? "" : `${past(item)} · `}${relativeTime(item.at)}`}
                {...(page && { onPress: () => openNote(page.id) })}
                trailing={
                  <RowButton
                    label="Undo"
                    accessibilityLabel={`Undo: ${past(item)}`}
                    disabled={!!undoing}
                    onPress={() => void undo(item)}
                  />
                }
              />
            );
          })}
        </RowGroup>
      )}
      {fold.open && done.length > shown && (
        <Action label="Show more" onPress={() => setShown((now) => now + SHOWN)} />
      )}
    </View>
  );
}
/** A question that was answered yes reads as what it did. */
const past = ({ kind, text, pages }: NoteUpkeepItem) =>
  kind === "group"
    ? `Put ${text.replace(/^Put /, "").replace(/\?$/, "")}`
    : kind === "merge"
      ? `Combined with “${pages[1]?.title}”`
      : text;
