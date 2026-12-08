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
import { Pressable, Text, View } from "react-native";
import { toast } from "sonner-native";
import { EnumChoice } from "../../components/forms/enum-choice";
import { formBlock, formRow } from "../../components/forms/form-row";
import { Action, Actions, Group, ToggleRow } from "../../components/forms/form-rows";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { Icon } from "../../components/icons";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SettingLabel } from "../../components/settings-row-content";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useCurrentSession } from "./budget-write";
import { useFinance, type useFinanceRead } from "./data";
import { confirmedRejection, rejectionReason } from "./mutations";
import { leaveFinanceSetup } from "./setup-navigation";
import { Page } from "./setup-pieces";
import { Card, Copy, FinanceRow, Section } from "./ui";

const blockerCopy: Record<FinanceOnboardingBlocker, string> = {
  source_required: "Add an account or import records to continue.",
  ownership_required: "Review account ownership to continue.",
  source_unavailable: "Your financial records could not be checked.",
  context_review_required: "Review each financial context answer.",
  context_unavailable: "Your financial context could not be checked.",
  display_review_required: "Review your display preferences.",
  automation_choice_required: "Choose whether to set up automation now or later.",
  registration_required: "Connect an authorized agent and choose its cadence, or select Later.",
};
const automationOptions = [
  { value: "later", label: "Later — use Finance manually" },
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

/** Production onboarding review for servers that predate the guided setup draft. */
export function SetupReview({
  initial,
  refetch,
}: {
  initial: FinanceOnboardingSnapshot;
  refetch: ReturnType<typeof useFinanceRead<FinanceOnboardingSnapshot>>["refetch"];
}) {
  const theme = useTheme();
  const accent = workspaceColor(theme, "finances");
  const [showReviewed, setShowReviewed] = useState(false);
  const [showDisplay, setShowDisplay] = useState(false);
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const current = useCurrentSession();
  // The review is pinned to the snapshot it was drafted against. A background refetch never
  // replaces a draft; only a confirmed write or an explicit reload does.
  const [snapshot, setSnapshot] = useState(initial);
  const [answers, setAnswers] = useState(() => dispositions(initial));
  const [displayReviewed, setDisplayReviewed] = useState(initial.displayPreferences.reviewed);
  const [choice, setChoice] = useState(initial.automationChoice);
  const [mustReload, setMustReload] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const readiness = deriveFinanceOnboardingReadiness(snapshot);
  const complete = snapshot.completedAt !== null;
  const dirty =
    displayReviewed !== snapshot.displayPreferences.reviewed ||
    choice !== snapshot.automationChoice ||
    snapshot.questions.some((question) => answers[question.questionId] !== question.disposition);
  const locked = pending || complete;
  useDirtyDismiss(dirty, pending);

  function adopt(next: FinanceOnboardingSnapshot) {
    setSnapshot(next);
    setAnswers(dispositions(next));
    setDisplayReviewed(next.displayPreferences.reviewed);
    setChoice(next.automationChoice);
  }
  // A newer server snapshot (say, after registering an automation) refreshes a review that has
  // no unsaved choices. It never replaces a draft, and never lifts the reload lock.
  const untouched = useRef(true);
  untouched.current = !dirty && !pending && !mustReload;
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
    const id = toast.loading("Reloading setup review…");
    try {
      const reloaded = await readAgain();
      if (!current()) return void toast.dismiss(id);
      if (reloaded) toast.success("Setup review reloaded", { id });
      else toast.error("Couldn’t reload the setup review. Your choices are still here.", { id });
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }
  async function write(operation: "save" | "complete") {
    if (busy.current || !choice || mustReload) return;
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
        ? [operation, snapshot.revision, choice, displayReviewed, reviewed]
        : [operation, snapshot.revision, choice],
    )}`;
    const idempotencyKey = requestKeys.get(slot) ?? randomUUID();
    requestKeys.set(slot, idempotencyKey);
    const common = {
      expectedRevision: snapshot.revision,
      idempotencyKey,
      automationChoice: choice,
    };
    const id = toast.loading(operation === "save" ? "Saving setup review…" : "Finishing setup…");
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
      if (!current()) return void toast.dismiss(id);
      adopt(next);
      client.setQueryData(["finances", owner, "onboarding"], next);
      if (operation === "save") toast.success("Setup review saved", { id });
      // Only the server's completion timestamp is completion.
      else if (next.completedAt) toast.success("Finance setup finished", { id });
      else toast.info("Setup is still pending", { id });
    } catch (error) {
      const rejected = confirmedRejection(error);
      if (rejected) requestKeys.delete(slot);
      if (!current()) return void toast.dismiss(id);
      if (rejected && error.status === 409) {
        const reloaded = await readAgain();
        if (!current()) return void toast.dismiss(id);
        if (!reloaded) setMustReload(true);
        toast.error(
          reloaded
            ? "This review changed elsewhere. Nothing was saved; the latest review is shown."
            : "This review changed elsewhere and couldn’t be reloaded. Reload the review before trying again.",
          { id },
        );
      } else if (rejected) {
        toast.error(
          `${operation === "save" ? "Setup review not saved." : "Setup not finished."}${rejectionReason(error)}`,
          { id },
        );
      } else {
        // The write may have landed. Nothing more is sent until the server's state is read.
        setMustReload(true);
        toast.error(
          operation === "save"
            ? "Couldn’t confirm the setup review was saved. Reload the review before trying again."
            : "Couldn’t confirm setup finished. Reload the review before trying again.",
          { id },
        );
      }
    } finally {
      busy.current = false;
      if (current()) setPending(false);
    }
  }

  const savedReviews = snapshot.questions.filter(
    (question) => question.disposition !== "unreviewed",
  );
  const questionsToReview = snapshot.questions.filter(
    (question) => question.disposition === "unreviewed",
  );

  function questionRow(question: FinanceOnboardingSnapshot["questions"][number]) {
    const value = answers[question.questionId] ?? question.disposition;
    const edited = value !== question.disposition;
    const answer =
      value === "answered" ? question.answerSummary : value === "none" ? "None" : "Not sure";
    const status = edited ? "Unsaved" : "Reviewed";
    const valueLabel =
      value === "unreviewed" ? "Needs an answer" : [status, answer].filter(Boolean).join(" · ");
    return (
      <EnumChoice
        key={question.questionId}
        stacked
        label={question.label}
        value={value}
        valueLabel={valueLabel}
        {...(value !== "unreviewed" && !edited && { icon: "check" as const })}
        valueColor={value === "unreviewed" ? accent : theme.secondary}
        disabled={locked}
        options={[
          ...(question.answerSummary !== null || question.disposition === "answered"
            ? [{ value: "answered", label: question.answerSummary ?? "Answered" }]
            : []),
          ...(question.allowsNone ? [{ value: "none", label: "None" }] : []),
          { value: "unknown", label: "Not sure" },
        ]}
        onChange={(next) =>
          setAnswers((previous) => ({
            ...previous,
            [question.questionId]: next as FinanceOnboardingDisposition,
          }))
        }
      />
    );
  }

  return (
    <Page
      title="Review your setup"
      step={0}
      back={leaveFinanceSetup}
      backLabel={complete ? "Back" : "Later"}
      secondary={complete ? () => void reload() : leaveFinanceSetup}
      secondaryLabel={complete ? "Reload review" : "Finish later"}
      next={complete ? leaveFinanceSetup : () => void write(dirty ? "save" : "complete")}
      nextLabel={complete ? "Done" : dirty ? "Save review" : "Finish setup"}
      disabled={
        pending || (!complete && (mustReload || (dirty ? !choice : !readiness.canComplete)))
      }
    >
      <SettingsAccentProvider workspace="finances">
        {snapshot.questions.length > 0 && (
          <Section title="Financial questions">
            <Copy secondary>
              {savedReviews.length} of {snapshot.questions.length} reviewed
            </Copy>
            {questionsToReview.length > 0 && <Group>{questionsToReview.map(questionRow)}</Group>}
            {savedReviews.length > 0 && (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showReviewed }}
                  onPress={() => setShowReviewed(!showReviewed)}
                  style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.xs }}
                >
                  <Text style={{ color: accent, fontSize: 16, fontWeight: "500" }}>
                    {showReviewed ? "Hide" : "Show"} {savedReviews.length} saved{" "}
                    {savedReviews.length === 1 ? "answer" : "answers"}
                  </Text>
                </Pressable>
                {showReviewed && <Group>{savedReviews.map(questionRow)}</Group>}
              </>
            )}
          </Section>
        )}
        <Section title="Preferences">
          <Group>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showDisplay }}
              onPress={() => setShowDisplay(!showDisplay)}
              style={formRow}
            >
              <SettingLabel>
                {displayReviewed ? "Display preferences reviewed" : "Review display preferences"}
              </SettingLabel>
              <View style={{ transform: [{ rotate: showDisplay ? "90deg" : "0deg" }] }}>
                <Icon name="chevron" size={16} color={theme.secondary} />
              </View>
            </Pressable>
            {showDisplay && (
              <View>
                {snapshot.displayPreferences.summary.length > 0 && (
                  <View style={formBlock}>
                    {snapshot.displayPreferences.summary.map((item) => (
                      <Copy key={item} secondary>
                        {item}
                      </Copy>
                    ))}
                  </View>
                )}
                <ToggleRow
                  label="I reviewed my display preferences"
                  value={displayReviewed}
                  disabled={locked}
                  onChange={setDisplayReviewed}
                />
              </View>
            )}
            <EnumChoice
              label="Automation"
              icon="agent"
              value={choice}
              valueLabel={
                choice === "later" ? "Later" : choice === "now" ? "Set up now" : "Choose when"
              }
              disabled={locked}
              options={automationOptions}
              onChange={(next) => setChoice(next as "later" | "now")}
            />
          </Group>
        </Section>
        {choice === "now" && !complete && (
          <Card rows>
            <FinanceRow
              title="Finance automations"
              subtitle="Register a host and the schedule you expect it to keep"
              icon="agent"
              onPress={() => router.push("/finance-automations")}
            />
          </Card>
        )}
        {complete ? (
          <Copy>Setup is complete. Your workspace remains available.</Copy>
        ) : (
          readiness.blockers
            .filter(
              (blocker) =>
                blocker !== "display_review_required" &&
                blocker !== "automation_choice_required" &&
                (blocker !== "context_review_required" || questionsToReview.length === 0),
            )
            .map((blocker) => (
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
