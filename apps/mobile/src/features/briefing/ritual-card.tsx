import { ApiClientError } from "@personal-os/api-client";
import {
  latestRitualResponses,
  type RitualActionInput,
  type RitualOccurrence,
  type RitualState,
  type RitualStep,
  ritualAnswerIsValid,
  ritualIsAnswered,
  ritualPhase,
  ritualProgress,
  ritualShouldPresent,
  ritualStepAnswered,
  ritualStepType,
  ritualThenLine,
  type TodayGlance,
  todayHeadline,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Pressable, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { GlassSurface } from "../../components/glass-surface";
import { Modal } from "../../components/modal";
import { useShown, useShownInterval } from "../../navigation/shown";
import { tabular } from "../../theme";
import { useAuth } from "../auth/context";
import { InboxStack } from "../decisions/inbox-stack";
import { ritualDeviceId } from "../rituals/device";
import { errorMessage } from "../tasks/data";
import {
  type RitualLiveActivity,
  type RitualLiveActivityStep,
  syncRitualLiveActivity,
} from "../widgets/ritual-live-activity";
import { glanceKey } from "./live-data";
import { RitualArc } from "./ritual-arc";
import { cardPalette, ritualPalette } from "./ritual-palette";
import { RitualScreen } from "./ritual-screen";
import { chartWorkspaces, useChartChoices } from "./ritual-source-step";
import { currentRitualKey } from "./setup-data";
import { useTodaySky } from "./sky-context";

const ritualKey = currentRitualKey;
type Snapshot = { state: RitualState; receivedAt: number };
const isConflict = (error: unknown) => error instanceof ApiClientError && error.status === 409;
const ritualName = (occurrence: RitualOccurrence) => occurrence.definition.title;

type Draft = { value: string | boolean; token: number };
const nothing: ReadonlySet<string> = new Set();

/**
 * The due ritual as a glass card at the foot of Today's header. The whole card opens it; it never
 * opens itself. Inside, skip is one tap (Dec 8 rituals decision 6) with a ten-second Undo on its
 * Sonner result, and the ritual finishes on its own once every step is answered.
 *
 * Seam: ritual pre-fill belongs here once an agent is connected (`glance.agentConnected`); there
 * is no pre-fill API yet, so the checklist always starts from the person's own answers.
 */
export function TodayRitualCard({
  style,
  otherwise = null,
}: {
  style?: StyleProp<ViewStyle>;
  /** What the header shows in the card's place when no ritual is due. */
  otherwise?: ReactNode;
} = {}) {
  const { sky } = useTodaySky();
  const { session, state: auth } = useAuth();
  const api = session.api();
  const owner = auth.user?.id;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!open) setOpened(false);
  }, [open]);
  const [busy, setBusy] = useState(false);
  // Answers show at once and settle in order behind the screen; each is dropped when its save ends.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // Answers whose save failed: their step comes back with them still in place.
  const [unsaved, setUnsaved] = useState<Record<string, string | boolean>>({});
  const token = useRef(0);
  // This visit's own bookkeeping: Show steps read, records opened, steps put off or reopened, and
  // the order of the answers for Undo. None of it needs to outlive the ritual.
  const [seen, setSeen] = useState(nothing);
  const [visited, setVisited] = useState(nothing);
  const [later, setLater] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const query = useQuery({
    queryKey: ritualKey(owner),
    queryFn: async (): Promise<Snapshot> => ({
      state: await api.getCurrentRitual(),
      receivedAt: Date.now(),
    }),
    enabled: !!owner,
    refetchInterval: useShownInterval(60_000),
    // A step checked on the Lock Screen is newer than any read, so opening nohmi always rereads.
    refetchOnWindowFocus: "always",
    meta: { scopedReadFeedback: true },
  });
  // A failed read never hides the card silently: one deduplicated, retryable Sonner error.
  const feedbackId = `today-ritual-${owner}`;
  const failed = query.isError;
  const refetch = useRef(query.refetch);
  refetch.current = query.refetch;
  // Only the page on screen says what failed. Opened again, it says so then.
  const onScreen = useShown();
  useEffect(() => {
    if (!onScreen) return;
    if (failed)
      actionToast("Couldn’t check your check-in").problem({
        id: feedbackId,
        description: "Today will try again shortly.",
        action: { label: "Retry", onClick: () => void refetch.current() },
      });
    else dismissToast(feedbackId);
  }, [failed, feedbackId, onScreen]);
  useEffect(() => () => void dismissToast(feedbackId), [feedbackId]);
  // Answers, Done and Skip run one at a time so each write carries the latest revision.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const snapshot = query.data;
  const occurrence = snapshot?.state.current ?? null;
  // Server time plus elapsed local time, so a wrong device clock cannot show or hide the card.
  const now = snapshot
    ? new Date(Date.parse(snapshot.state.serverNow) + Date.now() - snapshot.receivedAt)
    : null;
  const due = !!occurrence && !!now && ritualShouldPresent(occurrence, now.toISOString());
  const occurrenceId = occurrence?.id;
  const visit = useRef(occurrenceId);
  useEffect(() => {
    if (visit.current === occurrenceId) return;
    // Another ritual came due: nothing from the last one carries over.
    if (visit.current) setOpen(false);
    visit.current = occurrenceId;
    setDrafts({});
    setUnsaved({});
    setSeen(nothing);
    setVisited(nothing);
    setLater([]);
    setFocus(null);
    setTrail([]);
  }, [occurrenceId]);
  const live = snapshot
    ? ritualLiveActivity(due ? occurrence : null, {
        seen,
        later,
        glance: client.getQueryData<TodayGlance>(glanceKey(owner)),
      })
    : undefined;
  const liveKey = live === undefined ? undefined : JSON.stringify(live);
  // The Live Activity follows the card: shown while the ritual is due (if its setting is on) and
  // ended once it is done, skipped or over. Nothing changes until the first read arrives.
  useEffect(() => {
    if (liveKey === undefined) return;
    void syncRitualLiveActivity(JSON.parse(liveKey) as RitualLiveActivity | null);
  }, [liveKey]);
  // Tapping the Live Activity, or the Start check-in shortcut, asks for the due ritual by link.
  const asked = useLocalSearchParams<{ ritual?: string }>().ritual === "due";
  useEffect(() => {
    if (!asked || !snapshot) return;
    if (due) setOpen(true);
    router.setParams({ ritual: undefined });
  }, [asked, due, snapshot]);
  const { template, steps: defined } = occurrence?.definition ?? { template: null, steps: [] };
  // A morning or evening chart with no Decide step of its own offers what waits once it is done.
  // It is never a step, so it cannot hold up the chart.
  const choices = useChartChoices(
    open &&
      (template === "morning" || template === "evening") &&
      !defined.some((step) => ritualStepType(step) === "decide"),
  );
  // Finished while open: the screen stays to say so until the person leaves it.
  const finished = open && occurrence?.status === "completed";
  if (!snapshot || !occurrence || !now || !(due || finished)) return otherwise;
  const current = occurrence;
  const name = ritualName(current);
  const accept = (next: RitualState) =>
    client.setQueryData<Snapshot>(ritualKey(owner), { state: next, receivedAt: Date.now() });
  /** The occurrence as the cache holds it now, or null once it is settled or replaced. */
  const latest = () => {
    const cached = client.getQueryData<Snapshot>(ritualKey(owner))?.state.current;
    return cached?.id === current.id && cached.status === "pending" ? cached : null;
  };
  const forget = (stepId: string, mine: number) =>
    setDrafts((all) => {
      if (all[stepId]?.token !== mine) return all;
      const { [stepId]: _settled, ...rest } = all;
      return rest;
    });
  const reread = async () => accept(await api.getCurrentRitual());
  const mutation = async (revision: number) => ({
    requestId: randomUUID(),
    deviceId: await ritualDeviceId(),
    expectedRevision: revision,
    observedAt: new Date().toISOString(),
  });
  function enqueue<T>(work: () => Promise<T>) {
    const next = queue.current.then(work, work);
    queue.current = next.catch(() => {});
    return next;
  }

  /**
   * Records Done or Skip at the latest revision; one revision conflict rereads and reapplies.
   * Reading the last step finishes quietly, like the last answer: the screen already says so.
   * Resolves to whether it was recorded.
   */
  async function act(
    kind: Extract<RitualActionInput["kind"], "skip" | "complete">,
    { quiet = false } = {},
  ): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    const id = quiet
      ? feedbackId
      : actionToast(kind === "skip" ? "Skipping check-in…" : "Finishing check-in…").loading();
    try {
      const outcome = await enqueue(async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const target = latest();
          if (!target) {
            // The answer saved just before this one can finish the ritual on its own.
            const settled = client.getQueryData<Snapshot>(ritualKey(owner))?.state.current;
            return kind === "complete" &&
              settled?.id === current.id &&
              settled.status === "completed"
              ? "applied"
              : "changed";
          }
          const result = await api.recordRitualAction(target.id, {
            ...(await mutation(target.revision)),
            kind,
          });
          accept(result.state);
          if (result.outcome === "applied") return "applied";
          if (result.outcome !== "conflict") return "changed";
        }
        return "changed";
      });
      if (outcome === "applied" && kind === "skip") {
        actionToast(`${name} skipped`).success({
          id,
          action: { label: "Undo", onClick: () => void undoSkip() },
        });
        setOpen(false);
      } else if (outcome === "applied") {
        if (!quiet) actionToast(`${name} complete`).success({ id });
      } else
        actionToast("This check-in changed").error({
          id,
          description: "Open it again to continue.",
        });
      return outcome === "applied";
    } catch (error) {
      actionToast(
        kind === "skip" ? "Couldn’t skip this check-in" : "Couldn’t finish this check-in",
      ).error({ id, description: errorMessage(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Reopens the skipped occurrence while its window is still open. */
  async function undoSkip() {
    const id = actionToast("Reopening the ritual…").loading();
    try {
      const outcome = await enqueue(async () => {
        const target = client.getQueryData<Snapshot>(ritualKey(owner))?.state.current;
        if (target?.id !== current.id || target.status !== "skipped") return "changed";
        const result = await api.recordRitualAction(target.id, {
          ...(await mutation(target.revision)),
          kind: "undo_skip",
        });
        accept(result.state);
        return result.outcome;
      });
      if (outcome === "applied") actionToast(`${name} is open again`).success({ id });
      else actionToast("This ritual can no longer be reopened.").error({ id });
    } catch (error) {
      actionToast("This ritual can no longer be reopened.").error({
        id,
        description: errorMessage(error),
      });
    }
  }

  /** Answers save silently in order; a revision conflict rereads once, then only a failure toasts. */
  function answer(step: RitualStep, value: string | boolean) {
    const mine = ++token.current;
    setDrafts((all) => ({ ...all, [step.id]: { value, token: mine } }));
    setFocus(null);
    setUnsaved(({ [step.id]: _retried, ...rest }) => rest);
    const save = async () => {
      const target = latest();
      if (!target) return;
      const next = await api.saveRitualResponse(target.id, step.id, {
        ...(await mutation(target.revision)),
        value,
        submitted: ritualAnswerIsValid(step, value),
      });
      // The last answer finishes the ritual on the server, like Done; the screen then says so.
      accept(next);
    };
    void enqueue(async () => {
      try {
        try {
          await save();
        } catch (error) {
          if (!isConflict(error)) throw error;
          await reread();
          await save();
        }
      } catch (error) {
        setUnsaved((all) => ({ ...all, [step.id]: value }));
        actionToast("Couldn’t save this answer").error({ description: errorMessage(error) });
      } finally {
        forget(step.id, mine);
      }
    });
  }

  // What the person sees: the saved answers with the ones still being saved on top.
  const shown: RitualOccurrence = {
    ...current,
    responses: [
      ...current.responses.filter((response) => !drafts[response.stepId]),
      ...current.definition.steps.flatMap((step) => {
        const draft = drafts[step.id];
        if (!draft) return [];
        const at = current.dueAt;
        return [
          {
            id: step.id,
            requestId: step.id,
            stepId: step.id,
            value: draft.value,
            submitted: ritualAnswerIsValid(step, draft.value),
            observedAt: at,
            recordedAt: at,
          },
        ];
      }),
    ],
  };
  const saved = ritualProgress(shown, { seen, later });
  // The last answer completes the ritual on the server even when something to read comes after it.
  // While it is open, that is still offered before the screen says it is done.
  const reading = finished
    ? ritualProgress({ ...shown, status: "pending" }, { seen, later })
    : null;
  const unread =
    reading?.current &&
    [reading.current, ...reading.upcoming].every((row) => ritualStepType(row) === "show");
  const progress = unread ? reading : saved;
  const step =
    current.status === "completed" && !unread
      ? null
      : (progress.steps.find((row) => row.step.id === focus)?.step ?? progress.current);
  const total = progress.steps.length;
  const phase = ritualPhase(current.definition);
  const streak = snapshot.state.streakCount ?? 0;
  const waiting = current.status === "pending" && ritualIsAnswered(shown);

  function finish(done: RitualStep, record: () => void) {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setTrail((all) => [...all.filter((id) => id !== done.id), done.id]);
    record();
  }
  /** A tick comes off at once; anything typed or chosen opens again with its answer in place. */
  function reopen(target: RitualStep) {
    setTrail((all) => all.filter((id) => id !== target.id));
    setLater((all) => all.filter((id) => id !== target.id));
    if (ritualStepType(target) === "show")
      setSeen((all) => new Set([...all].filter((id) => id !== target.id)));
    else if (
      target.kind === "checkbox" &&
      progress.steps.some((row) => row.step.id === target.id && row.done)
    )
      answer(target, false);
    setFocus(target.id);
  }
  /** It opens again where the card says it is, not on a step that was only looked at again. */
  function close() {
    setOpen(false);
    setFocus(null);
  }
  const last = progress.steps.find((row) => row.step.id === trail.at(-1))?.step;
  // The answer that settles the ritual cannot be taken back, even while something is left to read.
  const values = latestRitualResponses(shown);
  const settling =
    current.status !== "pending" || defined.every((row) => ritualStepAnswered(row, values[row.id]));
  const undoable = last && (ritualStepType(last) === "show" || !settling);

  const palette = cardPalette(phase, { ...sky, dark: sky.inkOnDark });
  const then = progress.current ? ritualThenLine(progress.upcoming) : "";
  const count = `${name} · ${progress.doneCount} of ${total}`;
  return (
    <>
      {!(due && progress.current) ? (
        otherwise
      ) : (
        <GlassSurface
          onSky
          isInteractive
          colorScheme={palette.dark ? "dark" : "light"}
          style={[{ borderRadius: 26, overflow: "hidden" }, style]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${count}. ${progress.current.label}. ${then}`}
            accessibilityHint={`Opens ${name.toLowerCase()}`}
            onPress={() => setOpen(true)}
            style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16, gap: 6 }}
          >
            <RitualArc
              height={40}
              count={total}
              done={progress.doneCount}
              palette={palette}
              orb={24}
              dot={8}
            />
            <View>
              <Text
                maxFontSizeMultiplier={1.6}
                style={[tabular, { color: palette.secondary, fontSize: 14, fontWeight: "500" }]}
              >
                {streak > 1 ? `${count} · ${streak}-day streak` : count}
              </Text>
              <Text
                maxFontSizeMultiplier={1.6}
                numberOfLines={2}
                style={{
                  color: palette.ink,
                  fontSize: 22,
                  lineHeight: 27,
                  fontWeight: "700",
                  letterSpacing: -0.3,
                }}
              >
                {progress.current.label}
              </Text>
              <Text
                maxFontSizeMultiplier={1.6}
                numberOfLines={2}
                style={{ color: palette.secondary, fontSize: 14, marginTop: 2 }}
              >
                {then}
              </Text>
            </View>
          </Pressable>
        </GlassSurface>
      )}
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={close}
        onShow={() => setOpened(true)}
      >
        <RitualScreen
          opened={opened}
          name={name}
          template={template}
          progress={progress}
          current={step}
          value={
            (step && unsaved[step.id]) ??
            shown.responses.find((response) => response.stepId === step?.id)?.value
          }
          palette={ritualPalette(phase)}
          after={afterRitual(client.getQueryData<TodayGlance>(glanceKey(owner)), now)}
          choices={choices ? <InboxStack workspaces={chartWorkspaces(template)} /> : null}
          busy={busy}
          onUndo={undoable ? () => reopen(last) : undefined}
          onAnswer={(done, value) => finish(done, () => answer(done, value))}
          visited={!!step && visited.has(step.id)}
          onVisit={(target) => setVisited((all) => new Set([...all, target.id]))}
          onSeen={(done) =>
            finish(done, () => {
              setSeen((all) => new Set([...all, done.id]));
              setFocus(null);
              if (waiting && !progress.upcoming.length)
                void act("complete", { quiet: true }).then((recorded) => {
                  // Not recorded: the reading comes back, so it can be finished again.
                  if (!recorded) setSeen((all) => new Set([...all].filter((id) => id !== done.id)));
                });
            })
          }
          onReopen={reopen}
          onLater={(target) => {
            setLater((all) => [...all.filter((id) => id !== target.id), target.id]);
            setFocus(null);
          }}
          onSkip={() => void act("skip")}
          onFinish={
            waiting && defined.some((row) => row.optional)
              ? () => {
                  setSeen(new Set(defined.map((row) => row.id)));
                  void act("complete").then((recorded) => {
                    if (!recorded) setSeen(seen);
                  });
                }
              : undefined
          }
          onClose={close}
        />
      </Modal>
    </>
  );
}

/** The day's title as the ritual's last line: what comes next, or how tomorrow starts. */
export function afterRitual(glance: TodayGlance | undefined, now: Date): string | null {
  if (!glance) return null;
  const { title, detail } = todayHeadline(glance, now);
  const line = glance.tomorrowEvent && !glance.verdict.count && detail ? detail : title;
  return /[.!?]$/.test(line) ? line : `${line}.`;
}

/** What the day still needs once the ritual is over. The Lock Screen gets a count, never a title. */
function afterOnLockScreen(glance: TodayGlance | undefined): string | null {
  if (!glance) return null;
  const { count, kind } = glance.verdict;
  if (count > 0) return count === 1 ? "1 thing needs you" : `${count} things need you`;
  return kind === "clear" ? "Nothing else needs you" : null;
}

const liveKind = (step: RitualStep): RitualLiveActivityStep["kind"] => {
  const type = ritualStepType(step);
  if (type !== "ask") return type;
  return step.kind === "checkbox" ? "check" : "answer";
};

/** The Live Activity for a due ritual, or null when none should show. */
export function ritualLiveActivity(
  occurrence: RitualOccurrence | null,
  {
    glance,
    ...visit
  }: { seen?: ReadonlySet<string>; later?: readonly string[]; glance?: TodayGlance } = {},
): RitualLiveActivity | null {
  if (!occurrence?.definition.liveActivity) return null;
  const { steps, doneCount, current, upcoming } = ritualProgress(occurrence, visit);
  return {
    ritualId: occurrence.id,
    title: ritualName(occurrence),
    phase: ritualPhase(occurrence.definition),
    total: steps.length,
    done: doneCount,
    next: (current ? [current, ...upcoming] : []).map((step) => ({
      id: step.id,
      name: step.label,
      kind: liveKind(step),
    })),
    after: afterOnLockScreen(glance),
    endsAt: occurrence.expiresAt,
  };
}
