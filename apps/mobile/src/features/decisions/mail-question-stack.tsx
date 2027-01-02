import { ApiClientError } from "@personal-os/api-client";
import type { MailStewardshipQuestion } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action, Field } from "../../components/forms/form-rows";
import { InlineOptions } from "../../components/forms/inline-options";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { spacing } from "../../theme";
import { useFinance } from "../finances/data";
import { SenderAvatar } from "../mail/sender-avatar";
import type { WaitingCard } from "./decision-card";
import { LetterPicture } from "./decision-pictures";
import { DecisionStack, type StackDecision } from "./decision-stack";
import { useMailQuestions } from "./mail-asking";
import { useReadFailure } from "./read-failure";

/** The most answers one request takes. */
const batchSize = 100;

const conversations = (count: number) => `${count} conversation${count === 1 ? "" : "s"}`;
const day = (value: string) =>
  new Date(value).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

const revision = (question: MailStewardshipQuestion) => `${question.id}:${question.version}`;

/** Ties an answer to the message its card showed, so a newer one is looked at first. */
const asRead = ({ conversation }: MailStewardshipQuestion) =>
  conversation ? { expectedReceivedAt: conversation.receivedAt } : {};

/** Whether this one asks where a conversation belongs, so its subject says what it is about. */
const isFiling = (question: MailStewardshipQuestion) =>
  question.kind === "needs_disposition" && question.options.length > 0;

/** A question with two short answers is answered by its two buttons, a plain No on the left. */
function twoAnswers(question: MailStewardshipQuestion) {
  const [first, second, ...rest] = question.options;
  if (isFiling(question) || !first || !second || rest.length) return;
  if (first.label.length > 20 || second.label.length > 20) return;
  return /^no\b/i.test(first.label) ? { yes: second, no: first } : { yes: first, no: second };
}

/** What the person did with these questions on this visit. */
export function useQuestionVisit() {
  const [later, setLater] = useState<ReadonlySet<string>>(() => new Set());
  // Answered here but possibly still in the last read, so they are never sent twice.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  return {
    later,
    answered,
    leave: (id: string) => setLater((current) => new Set(current).add(id)),
    settle: (revisions: readonly string[]) =>
      setAnswered((current) => new Set([...current, ...revisions])),
    /** Asks one again whose answer wasn't saved. */
    unsettle: (gone: string) =>
      setAnswered((current) => new Set([...current].filter((key) => key !== gone))),
    /** Asks again what was left for later. */
    reopen: () => setLater(new Set()),
  };
}
type QuestionVisit = ReturnType<typeof useQuestionVisit>;

/** The questions still to ask on this visit. */
export const openQuestions = (
  questions: readonly MailStewardshipQuestion[] | undefined,
  { later, answered }: QuestionVisit,
) =>
  (questions ?? []).filter(
    (question) => !later.has(question.id) && !answered.has(revision(question)),
  );

/**
 * What nohmi asks about mail, one card at a time. A conversation it can't file alone comes with the
 * place it suggests; any other question takes a choice or a typed answer. Later leaves the card for
 * another visit, and one action takes every suggestion still showing. `onEmpty` runs once no card is
 * left to show here.
 */
export function MailQuestionStack({
  first,
  onChanged,
  onEmpty,
  openConversation,
  behind,
  enters,
  finishes = false,
  visit: shared,
}: {
  /** The question a link asked for; it shows on top. */
  first?: string | undefined;
  onChanged: () => void;
  onEmpty: () => void;
  openConversation: (threadId: string) => void;
  /** Questions another owner asks after these. */
  behind?: readonly WaitingCard[];
  enters?: boolean;
  finishes?: boolean;
  /** The page's own record of this visit, when it outlives this stack. */
  visit?: QuestionVisit;
}) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const query = useMailQuestions();
  useReadFailure(query, `mail-questions-${owner}`, "Couldn’t load these questions");
  // The place picked instead of the suggestion.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [choosing, setChoosing] = useState<string>();
  const own = useQuestionVisit();
  const visit = shared ?? own;
  const { leave, settle, unsettle } = visit;
  const [saving, setSaving] = useState(false);
  const [answering, setAnswering] = useState(0);
  const busy = useRef(false);

  const waiting = openQuestions(query.data, visit);
  const index = waiting.findIndex((question) => question.id === first);
  if (index > 0) waiting.unshift(...waiting.splice(index, 1));
  const place = (question: MailStewardshipQuestion) => {
    const value = picked[question.id] ?? question.suggestion?.answer;
    return question.options.find((option) => option.value === value);
  };
  const answerTo = (question: MailStewardshipQuestion) => {
    const chosen = place(question);
    if (chosen) return chosen;
    const words = typed[question.id]?.trim();
    return !question.options.length && words
      ? { label: "Send answer", value: words, typed: true }
      : undefined;
  };
  const ready = waiting.filter((question) => isFiling(question) && place(question));

  const empty =
    query.isSuccess &&
    query.isFetchedAfterMount &&
    !query.isFetching &&
    !waiting.length &&
    // An answer that isn't saved brings its question back.
    answering === 0;
  const report = useRef(onEmpty);
  report.current = onEmpty;
  useEffect(() => {
    if (empty) report.current();
  }, [empty]);

  async function refresh() {
    onChanged();
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      client.invalidateQueries({ queryKey: ["mail", owner] }),
    ]);
  }

  async function acceptAll() {
    if (busy.current || answering) return;
    busy.current = true;
    setSaving(true);
    const id = actionToast(`Sorting ${conversations(ready.length)}…`).loading();
    const answers = ready.flatMap((question) => {
      const answer = place(question)?.value;
      return answer
        ? [
            {
              questionId: question.id,
              answer,
              expectedVersion: question.version,
              ...asRead(question),
            },
          ]
        : [];
    });
    let saved = 0;
    try {
      for (let start = 0; start < answers.length; start += batchSize) {
        const result = await api.answerMailQuestions({
          answers: answers.slice(start, start + batchSize),
        });
        saved += result.answered.length;
        const done = new Set(result.answered.map((question) => question.id));
        const sent = ready.filter((question) => done.has(question.id)).map(revision);
        settle(sent);
      }
      if (!currentSession()) return void dismissToast(id);
      if (saved === answers.length) actionToast(`${conversations(saved)} sorted`).success({ id });
      else
        actionToast(`${saved} of ${conversations(answers.length)} sorted`).info({
          id,
          description: "The rest changed since they loaded. Check what still waits.",
        });
    } catch {
      if (!currentSession()) return void dismissToast(id);
      actionToast("Couldn’t confirm every conversation was sorted").error({
        id,
        description: "Check what still waits.",
      });
    } finally {
      // The cards stay off until the reread drops the answered ones.
      await refresh().catch(() => undefined);
      busy.current = false;
      setSaving(false);
    }
  }

  const cards = waiting.map((question): StackDecision & { source: MailStewardshipQuestion } => {
    const pair = twoAnswers(question);
    const chosen = pair?.yes ?? answerTo(question);
    const about = question.conversation;
    const filing = isFiling(question);
    const subject = about?.subject.trim() || "No subject";
    const from = about ? `${about.from} · ${day(about.receivedAt)}` : null;
    return {
      key: revision(question),
      workspace: "mail",
      question: !filing ? question.reason : chosen ? `${chosen.label}?` : "Where does this belong?",
      detail: about ? [subject, from].join(" · ") : null,
      ...(about && {
        picture: (
          <LetterPicture
            leading={<SenderAvatar from={{ name: about.from, address: about.from }} size={24} />}
            from={about.from}
            words={subject}
          />
        ),
      }),
      more: "Read it",
      onMore: () => openConversation(question.threadId),
      reason: !filing
        ? null
        : question.suggestion && chosen?.value === question.suggestion.answer
          ? question.suggestion.reason
          : question.reason,
      yesLabel:
        chosen?.label ??
        (filing ? "Choose a place" : question.options.length ? "Choose an answer" : "Send answer"),
      noLabel: pair?.no.label ?? "Later",
      canYes: !!chosen && !saving,
      ...(pair && {
        actions: [
          {
            id: "later",
            label: "Later",
            icon: "clock" as const,
            onPress: () => leave(question.id),
          },
        ],
      }),
      ...(question.options.length > 0 &&
        !pair &&
        chosen &&
        choosing !== question.id && {
          actions: [
            {
              id: "other",
              label: filing ? "Another place" : "Another answer",
              icon: "archive" as const,
              onPress: () => setChoosing(question.id),
            },
          ],
        }),
      ...(!question.options.length || choosing === question.id || !chosen
        ? {
            needsBody: true,
            body: (
              <SettingsAccentProvider workspace="mail">
                {question.options.length ? (
                  <InlineOptions
                    value={chosen?.value ?? null}
                    options={question.options}
                    onChange={(value) => {
                      setPicked((current) => ({ ...current, [question.id]: value }));
                      setChoosing(undefined);
                    }}
                  />
                ) : (
                  <View style={{ marginHorizontal: -spacing.lg }}>
                    <Field
                      compact={false}
                      label="Your answer"
                      value={typed[question.id] ?? ""}
                      maxLength={2000}
                      editable={!saving && answering === 0}
                      onChangeText={(value) =>
                        setTyped((current) => ({ ...current, [question.id]: value }))
                      }
                    />
                  </View>
                )}
              </SettingsAccentProvider>
            ),
          }
        : {}),
      source: question,
    };
  });

  if (!waiting.length) return null;
  return (
    <SettingsAccentProvider workspace="mail">
      <View style={{ gap: spacing.sm }}>
        <DecisionStack
          decisions={cards}
          current={currentSession}
          {...(behind ? { behind } : {})}
          {...(enters ? { enters } : {})}
          finishes={finishes}
          onLeave={(key, side) => {
            const source = waiting.find((question) => revision(question) === key);
            if (source && side === "no" && !twoAnswers(source)) leave(source.id);
            else settle([key]);
          }}
          onReturn={(key) => unsettle(key)}
          decide={async ({ source }, side) => {
            const pair = twoAnswers(source);
            if (side === "no" && !pair) {
              return { outcome: "applied", title: "Left for later" };
            }
            const chosen = pair ? pair[side] : answerTo(source);
            if (!chosen || busy.current) return { outcome: "unconfirmed" };
            setAnswering((count) => count + 1);
            try {
              await api.answerMailQuestion(source.id, {
                answer: chosen.value,
                expectedVersion: source.version,
                ...asRead(source),
                generalize: false,
              });
            } catch (error) {
              unsettle(revision(source));
              if (!currentSession()) return { outcome: "abandoned" };
              void refresh();
              const stale =
                error instanceof ApiClientError && (error.status === 409 || error.status === 404);
              return { outcome: stale ? "stale" : "unconfirmed" };
            } finally {
              setAnswering((count) => count - 1);
            }
            if (!currentSession()) {
              unsettle(revision(source));
              return { outcome: "abandoned" };
            }
            void refresh();
            return { outcome: "applied", title: isFiling(source) ? chosen.label : "Answer sent" };
          }}
        />
        {ready.length > 1 && (
          <View style={{ alignItems: "flex-end" }}>
            <Action
              label={`Accept all ${ready.length} suggestions`}
              disabled={saving || answering > 0}
              onPress={() => void acceptAll()}
            />
          </View>
        )}
      </View>
    </SettingsAccentProvider>
  );
}
