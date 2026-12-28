import {
  deriveFinanceOnboardingReadiness,
  type FinanceOnboardingBlocker,
  type FinanceOnboardingDisposition,
  type FinanceOnboardingSnapshot,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Actions, Group } from "../../components/forms/form-rows";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useCurrentSession } from "./current-session";
import { useFinance, type useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { DisplayQuestion, type DisplayStep, displayTitles } from "./setup-display";
import { leaveFinanceSetup } from "./setup-navigation";
import { Page } from "./setup-pieces";
import { questionTitles, SetupQuestion } from "./setup-question";
import { Card, Copy, FinanceRow, Section } from "./ui";

const blockerCopy: Record<FinanceOnboardingBlocker, string> = {
  source_required: "Add an account or import records to continue.",
  ownership_required: "Say which accounts are yours to continue.",
  source_unavailable: "Your financial records could not be checked.",
  context_review_required: "Answer each question, or say you’re not sure.",
  context_unavailable: "Your answers could not be checked.",
  display_review_required: "Review your display preferences.",
  automation_choice_required: "Choose whether to set up an agent now or later.",
  registration_required: "Connect an agent and pick how often it runs, or choose Later.",
};
const automationOptions = [
  { value: "later", label: "Later. nohmi works without it" },
  { value: "now", label: "Set up automation now" },
] as const;

type Answers = Record<string, FinanceOnboardingDisposition>;
const dispositions = (snapshot: FinanceOnboardingSnapshot): Answers =>
  Object.fromEntries(
    snapshot.questions.map((question) => [question.questionId, question.disposition]),
  );

/**
 * One key per distinct request, per person. A request whose outcome is unknown keeps its key, so
 * sending the same draft against the same revision again cannot be applied twice.
 */
const requestKeys = new Map<string, string>();

/** Resolve outstanding answers against the onboarding snapshot before completion. */
export function SetupReview({
  initial,
  refetch,
  onComplete,
}: {
  onComplete?: () => void;
  initial: FinanceOnboardingSnapshot;
  refetch: ReturnType<typeof useFinanceRead<FinanceOnboardingSnapshot>>["refetch"];
}) {
  const [step, setStep] = useState<string | null>(() =>
    initial.completedAt
      ? null
      : (initial.questions.find((q) => q.disposition === "unreviewed")?.questionId ??
        (!initial.displayPreferences.reviewed ? "transactions" : null)),
  );
  const [visited, setVisited] = useState<Partial<Record<DisplayStep, boolean>>>({});
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  // The review is pinned to the snapshot it was drafted against. A background refetch never
  // replaces a draft; only a confirmed write or an explicit reload does.
  const [snapshot, setSnapshot] = useState(initial);
  const [answers, setAnswers] = useState(() => dispositions(initial));
  const [displayReviewed, setDisplayReviewed] = useState(initial.displayPreferences.reviewed);
  // nohmi works without automation, so an unanswered choice starts at Later.
  const [choice, setChoice] = useState<"later" | "now">(initial.automationChoice ?? "later");
  const [mustReload, setMustReload] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const complete = snapshot.completedAt !== null;
  const dirty =
    displayReviewed !== snapshot.displayPreferences.reviewed ||
    choice !== (snapshot.automationChoice ?? "later") ||
    snapshot.questions.some((question) => answers[question.questionId] !== question.disposition);
  // One press saves the answers and finishes when nothing on this screen is left to answer.
  const readiness = deriveFinanceOnboardingReadiness({
    ...snapshot,
    automationChoice: choice,
    // Saving reviews these answers. With nothing to save, the server's own verdict stands.
    contextReview:
      dirty && snapshot.contextReview === "needs_review" ? "reviewed" : snapshot.contextReview,
    displayPreferences: { ...snapshot.displayPreferences, reviewed: displayReviewed },
    questions: snapshot.questions.map((question) => ({
      ...question,
      disposition: answers[question.questionId] ?? question.disposition,
    })),
  });
  const locked = pending || complete;
  useDirtyDismiss(dirty, pending);

  function adopt(next: FinanceOnboardingSnapshot) {
    setSnapshot(next);
    setAnswers(dispositions(next));
    setDisplayReviewed(next.displayPreferences.reviewed);
    setChoice(next.automationChoice ?? "later");
  }
  // A newer server snapshot (say, after registering an automation) refreshes a review that has
  // no unsaved choices. It never replaces a draft, and never lifts the reload lock.
  const untouched = useRef(true);
  untouched.current = !dirty && !pending && !mustReload && !step;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new snapshot is adopted.
  useEffect(() => {
    // Revisions only advance, so an older read that lands late is not a newer snapshot.
    if (untouched.current && initial !== snapshot && initial.revision >= snapshot.revision)
      adopt(initial);
  }, [initial]);
  /** Replaces the draft with what the server holds now. False when that could not be read. */
  async function readAgain() {
    const result = await refetch();
    if (!current() || result.isError || !result.data) return false;
    adopt(result.data);
    setMustReload(false);
    return true;
  }
  async function reload() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    const id = actionToast("Reloading setup review…").loading();
    try {
      const reloaded = await readAgain();
      if (!current()) return void dismissToast(id);
      if (reloaded) actionToast("Setup review reloaded").success({ id });
      else
        actionToast("Couldn’t reload the setup review. Your choices are still here.").error({ id });
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }
  /** Saves what changed, then finishes in the same press once the server agrees it can. */
  async function finish() {
    if (!dirty && snapshot.automationChoice === choice) return void (await write("complete"));
    const saved = await write("save");
    if (saved && deriveFinanceOnboardingReadiness(saved).canComplete)
      await write("complete", saved);
  }
  async function write(operation: "save" | "complete", from = snapshot) {
    if (busy.current || mustReload) return;
    busy.current = true;
    setPending(true);
    const reviewed = snapshot.questions.flatMap((question) => {
      const disposition = answers[question.questionId];
      return disposition && disposition !== "unreviewed"
        ? [{ questionId: question.questionId, disposition }]
        : [];
    });
    const slot = `${owner}:${JSON.stringify(
      operation === "save"
        ? [operation, from.revision, choice, displayReviewed, reviewed]
        : [operation, from.revision, choice],
    )}`;
    const idempotencyKey = requestKeys.get(slot) ?? randomUUID();
    requestKeys.set(slot, idempotencyKey);
    const common = {
      expectedRevision: from.revision,
      idempotencyKey,
      automationChoice: choice,
    };
    const id = actionToast(
      operation === "save" ? "Saving setup review…" : "Finishing setup…",
    ).loading();
    try {
      const next =
        operation === "save"
          ? await api.saveFinanceOnboardingAnswers({
              ...common,
              displayPreferencesReviewed: displayReviewed,
              answers: reviewed,
            })
          : await api.completeFinanceOnboarding(common);
      requestKeys.delete(slot);
      if (!current()) return void dismissToast(id);
      adopt(next);
      client.setQueryData(["finances", owner, "onboarding"], next);
      if (operation === "save") actionToast("Setup review saved").success({ id });
      // Only the server's completion timestamp is completion.
      else if (next.completedAt) {
        actionToast("Finance setup finished").success({ id });
        onComplete?.();
      } else actionToast("Setup is still pending").info({ id });
      return next;
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) requestKeys.delete(slot);
      if (!current()) return void dismissToast(id);
      if (rejected && error.status === 409) {
        const reloaded = await readAgain();
        if (!current()) return void dismissToast(id);
        if (!reloaded) setMustReload(true);
        actionToast(
          reloaded
            ? "This review changed elsewhere. Nothing was saved; the latest review is shown."
            : "This review changed elsewhere and couldn’t be reloaded. Reload the review before trying again.",
        ).error({ id });
      } else if (rejected) {
        actionToast(
          `${operation === "save" ? "Setup review not saved." : "Setup not finished."}${rejectionReason(error)}`,
        ).error({ id });
      } else {
        // The write may have landed. Nothing more is sent until the server's state is read.
        setMustReload(true);
        actionToast(
          operation === "save"
            ? "Couldn’t confirm the setup review was saved. Reload the review before trying again."
            : "Couldn’t confirm setup finished. Reload the review before trying again.",
        ).error({ id });
      }
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }

  const questionsToReview = snapshot.questions.filter(
    (q) => answers[q.questionId] === "unreviewed",
  );
  const question = snapshot.questions.find((q) => q.questionId === step);
  const close = () => setStep(null);
  if (question)
    return (
      <SettingsAccentProvider workspace="finances">
        <SetupQuestion
          key={question.questionId}
          question={question}
          step={snapshot.questions.indexOf(question)}
          back={close}
          next={(value) => {
            setAnswers((previous) => ({ ...previous, [question.questionId]: value }));
            const remaining = questionsToReview.find((q) => q.questionId !== question.questionId);
            setStep(remaining?.questionId ?? (!displayReviewed ? "transactions" : null));
          }}
        />
      </SettingsAccentProvider>
    );
  if (step === "transactions" || step === "spending")
    return (
      <SettingsAccentProvider workspace="finances">
        <DisplayQuestion
          key={step}
          kind={step}
          step={snapshot.questions.length + (step === "spending" ? 1 : 0)}
          back={close}
          next={() => {
            const seen = { ...visited, [step]: true };
            setVisited(seen);
            if (seen.transactions && seen.spending) setDisplayReviewed(true);
            setStep(step === "transactions" ? "spending" : null);
          }}
        />
      </SettingsAccentProvider>
    );
  return (
    <Page
      title="Review your setup"
      step={0}
      back={leaveFinanceSetup}
      backLabel={complete ? "Back" : "Later"}
      secondary={complete ? () => void reload() : leaveFinanceSetup}
      secondaryLabel={complete ? "Reload review" : "Finish later"}
      next={
        complete
          ? leaveFinanceSetup
          : () => void (dirty && !readiness.canComplete ? write("save") : finish())
      }
      nextLabel={
        complete ? "Done" : dirty && !readiness.canComplete ? "Save review" : "Finish setup"
      }
      disabled={pending || (!complete && (mustReload || (!dirty && !readiness.canComplete)))}
    >
      <SettingsAccentProvider workspace="finances">
        <Copy secondary>
          {complete
            ? "These are the answers nohmi uses. Tap Back when you’re done."
            : "These are the last things nohmi needs to know. Tap any that need an answer. If you’re not sure, say so and move on."}
        </Copy>
        <Section title="Financial questions">
          <Copy secondary>
            {snapshot.questions.length - questionsToReview.length} of {snapshot.questions.length}{" "}
            reviewed
          </Copy>
          <Card rows>
            {snapshot.questions.map((q) => {
              const answer = answers[q.questionId];
              const summary =
                answer === "answered"
                  ? (initial.questions.find((item) => item.questionId === q.questionId)
                      ?.answerSummary ??
                    q.answerSummary ??
                    "Answered")
                  : answer === "none"
                    ? "None"
                    : answer === "unknown"
                      ? "Not sure"
                      : "Needs an answer";
              return (
                <FinanceRow
                  key={q.questionId}
                  title={questionTitles[q.questionId] ?? q.label}
                  subtitle={
                    answer !== q.disposition && answer !== "answered"
                      ? `Unsaved · ${summary}`
                      : summary
                  }
                  icon={answer === "unreviewed" ? "edit" : "check"}
                  {...(!locked && { onPress: () => setStep(q.questionId) })}
                />
              );
            })}
          </Card>
        </Section>
        <Section title="Preferences">
          <Card rows>
            {(["transactions", "spending"] as const).map((kind) => (
              <FinanceRow
                key={kind}
                title={displayTitles[kind]}
                subtitle={displayReviewed || visited[kind] ? "Reviewed" : "Needs review"}
                {...(!locked && { onPress: () => setStep(kind) })}
              />
            ))}
          </Card>
          <Group>
            <EnumChoice
              label="Automation"
              icon="agent"
              value={choice}
              valueLabel={choice === "later" ? "Later" : "Set up now"}
              disabled={locked}
              options={automationOptions}
              onChange={(next) => setChoice(next as "later" | "now")}
            />
          </Group>
        </Section>
        <Copy secondary>
          Automation means an AI agent you connect, like Claude, checks your finances on a schedule
          and sorts charges for you. nohmi works without it.
        </Copy>
        {choice === "now" && !complete && (
          <Card rows>
            <FinanceRow
              title="Finance automations"
              subtitle="Pick the agent and how often it checks"
              icon="agent"
              onPress={() => router.push("/finance-automations")}
            />
          </Card>
        )}
        {complete ? (
          <Copy>Setup is complete. Your workspace remains available.</Copy>
        ) : (
          readiness.blockers.map((blocker) => (
            <Copy key={blocker} secondary>
              {blockerCopy[blocker]}
            </Copy>
          ))
        )}
        {!complete && mustReload && (
          <>
            <Copy secondary>Reload the saved answers before trying again.</Copy>
            <Actions inset={false}>
              <Action
                label="Reload setup review"
                disabled={pending}
                onPress={() => void reload()}
              />
            </Actions>
          </>
        )}
      </SettingsAccentProvider>
    </Page>
  );
}
