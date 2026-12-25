import { ApiClientError } from "@personal-os/api-client";
import type { MailStewardshipQuestion } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Action } from "../../components/forms/form-rows";
import { InlineOptions } from "../../components/forms/inline-options";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { spacing } from "../../theme";
import { useFinance } from "../finances/data";
import { DecisionStack, type StackDecision } from "./decision-stack";
import { useReadFailure } from "./read-failure";

type Api = ReturnType<typeof useFinance>["api"];
/** The most answers one request takes. */
const batchSize = 100;

const conversations = (count: number) => `${count} conversation${count === 1 ? "" : "s"}`;
const day = (value: string) =>
  new Date(value).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });

const revision = (question: MailStewardshipQuestion) => `${question.id}:${question.version}`;

/** Ties an answer to the message its card showed, so a newer one is looked at first. */
const asRead = ({ conversation }: MailStewardshipQuestion) =>
  conversation ? { expectedReceivedAt: conversation.receivedAt } : {};

/** Every open question about where a conversation belongs, oldest first. */
async function readFilingQuestions(api: Api) {
  const items: MailStewardshipQuestion[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await api.listMailQuestions({ limit: 100, ...(cursor ? { cursor } : {}) });
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  // One without choices takes a typed answer, so it is asked on its own card instead.
  return items.filter(
    (question) => question.kind === "needs_disposition" && question.options.length > 0,
  );
}

/**
 * Conversations nohmi can't file alone, one card at a time with the place it suggests. Yes takes
 * the suggestion, Later leaves the card for another visit, and one action takes every suggestion
 * still showing. `onEmpty` runs once no card is left to show here.
 */
export function MailQuestionStack({
  first,
  onChanged,
  onEmpty,
  openConversation,
}: {
  /** The question a link asked for; it shows on top. */
  first?: string | undefined;
  onChanged: () => void;
  onEmpty: () => void;
  openConversation: (threadId: string) => void;
}) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["decisions", owner, "mail-questions"],
    queryFn: () => readFilingQuestions(api),
    enabled: !!owner,
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
  });
  useReadFailure(query, `mail-questions-${owner}`, "Couldn’t load these questions");
  // The place picked instead of the suggestion, and the cards left for later, on this visit.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [choosing, setChoosing] = useState<string>();
  const [later, setLater] = useState<ReadonlySet<string>>(() => new Set());
  // Answered here but possibly still in the last read, so they are never sent twice.
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [answering, setAnswering] = useState(0);
  const busy = useRef(false);

  const waiting = (query.data ?? []).filter(
    (question) => !later.has(question.id) && !answered.has(revision(question)),
  );
  const index = waiting.findIndex((question) => question.id === first);
  if (index > 0) waiting.unshift(...waiting.splice(index, 1));
  const place = (question: MailStewardshipQuestion) => {
    const value = picked[question.id] ?? question.suggestion?.answer;
    return question.options.find((option) => option.value === value);
  };
  const ready = waiting.filter((question) => place(question));

  const empty =
    query.isSuccess && query.isFetchedAfterMount && !query.isFetching && !waiting.length;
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
        setAnswered((current) => new Set([...current, ...sent]));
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
    const chosen = place(question);
    const about = question.conversation;
    return {
      key: revision(question),
      workspace: "mail",
      question: about?.subject.trim() || "No subject",
      detail: about ? `${about.from} · ${day(about.receivedAt)}` : null,
      reason:
        question.suggestion && chosen?.value === question.suggestion.answer
          ? question.suggestion.reason
          : question.reason,
      yesLabel: chosen?.label ?? "Choose a place",
      noLabel: "Later",
      canYes: !!chosen && !saving,
      body: (
        <SettingsAccentProvider workspace="mail">
          {choosing === question.id ? (
            <InlineOptions
              value={chosen?.value ?? null}
              options={question.options}
              onChange={(value) => {
                setPicked((current) => ({ ...current, [question.id]: value }));
                setChoosing(undefined);
              }}
            />
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              <Action
                label="Open conversation"
                onPress={() => openConversation(question.threadId)}
              />
              <Action label="Choose another place" onPress={() => setChoosing(question.id)} />
            </View>
          )}
        </SettingsAccentProvider>
      ),
      source: question,
    };
  });

  return (
    <SettingsAccentProvider workspace="mail">
      <View style={{ gap: spacing.sm }}>
        <DecisionStack
          decisions={cards}
          current={currentSession}
          decide={async ({ source }, side) => {
            if (side === "no") {
              setLater((current) => new Set(current).add(source.id));
              return { outcome: "applied", title: "Left for later" };
            }
            const chosen = place(source);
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
              if (!currentSession()) return { outcome: "abandoned" };
              void refresh();
              const stale =
                error instanceof ApiClientError && (error.status === 409 || error.status === 404);
              return { outcome: stale ? "stale" : "unconfirmed" };
            } finally {
              setAnswering((count) => count - 1);
            }
            if (!currentSession()) return { outcome: "abandoned" };
            setAnswered((current) => new Set(current).add(revision(source)));
            void refresh();
            return { outcome: "applied", title: chosen.label };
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
