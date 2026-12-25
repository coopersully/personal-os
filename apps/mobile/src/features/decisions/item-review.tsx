import { ApiClientError } from "@personal-os/api-client";
import { normalizedPath } from "@personal-os/client-features/navigation";
import type { AgentAccessWorkItem, MailStewardshipQuestion } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import { actionToast, confirmWithUndo, dismissToast } from "../../components/action-toast";
import { dispatch } from "../../navigation/dispatch";
import { useTheme } from "../../theme";
import { useFinance } from "../finances/data";
import { offerLink } from "../links/pending";
import { answerFailure } from "../mail/logic";
import { MailQuestionStack } from "./mail-question-stack";
import { useReadFailure } from "./read-failure";

/** The workspaces whose review links open their decisions screen (inventory A-T7, A-C5, A-M5). */
export type ReviewWorkspace = "calendar" | "mail" | "tasks";
type Api = ReturnType<typeof useFinance>["api"];

/** The work item that stands for every open question about where a conversation belongs. */
const isQuestionStack = (entry: AgentAccessWorkItem) => entry.id.startsWith("mail-questions:");
const isQuestion = (entry: AgentAccessWorkItem) => entry.id.startsWith("mail-question:");
const asksInMail = (entry: AgentAccessWorkItem) => isQuestionStack(entry) || isQuestion(entry);

const unavailableTitle = "Review unavailable";
const unavailableDetail = "This review is no longer available. It may already be resolved.";

/** A read made on this screen that succeeded: a cached page or a failed reread proves nothing. */
function freshlyRead(query: {
  isSuccess: boolean;
  isFetchedAfterMount: boolean;
  isFetching: boolean;
}) {
  return query.isSuccess && query.isFetchedAfterMount && !query.isFetching;
}

/** Every waiting work item of one workspace, read page by page as the web review session did. */
export async function readWorkItems(api: Api, workspace: ReviewWorkspace) {
  const items: AgentAccessWorkItem[] = [];
  let cursor: string | null | undefined;
  let unavailable = false;
  do {
    const page = await api.listAgentAccessWorkItems({
      domain: workspace,
      limit: 10,
      ...(cursor ? { cursor } : {}),
    });
    items.push(...page.items);
    unavailable ||= page.unavailableDomains.includes(workspace);
    cursor = page.nextCursor;
  } while (cursor);
  return { items, unavailable };
}

/**
 * Where a focused review closes to: the page it was opened over (`return`, the same workspace
 * only), else the workspace's decisions without the item. The return goes through the central
 * dispatch, so it opens canonical and in the host that owns it.
 */
export function reviewExit(workspace: ReviewWorkspace, returnTo?: string | undefined): string {
  if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
    let url: URL | undefined;
    try {
      url = new URL(returnTo, "https://nohmi.invalid");
    } catch {
      // An address that does not parse names no page; the decisions are the fallback.
    }
    if (url?.origin === "https://nohmi.invalid" && normalizedPath(url.pathname) === `/${workspace}`)
      return dispatch(`${url.pathname}${url.search}`).href;
  }
  return `/${workspace}/decisions`;
}

function useWorkItems(workspace: ReviewWorkspace) {
  const { api, owner } = useFinance();
  const query = useQuery({
    queryKey: ["decisions", owner, "work-items", workspace],
    queryFn: () => readWorkItems(api, workspace),
    enabled: !!owner,
    // A focused review reads afresh even when a recent page is cached: that page can predate it.
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
  });
  useReadFailure(query, `work-items-${owner}-${workspace}`, "Couldn’t load this review");
  return query;
}

/**
 * One review item opened by a workspace link (`/{workspace}?review=<item>`, inventory W-25), shown
 * above that workspace's decisions in place of the web review overlay. Attention items resolve or
 * dismiss here with a ten-second Undo, Mail questions are answered here, and a Mail rule is the
 * rule card the decision stack below already focuses. An item that is gone closes the review with
 * one Sonner notice.
 */
export function ItemReview({
  workspace,
  item,
  returnTo,
}: {
  workspace: ReviewWorkspace;
  item: string;
  returnTo?: string | undefined;
}) {
  const query = useWorkItems(workspace);
  // Several filing questions are one item, so a link to one of them, or to the turn that asked
  // them, opens the stack.
  const found =
    query.data?.items.find((entry) => entry.id === item) ??
    (/^mail-(question|run):/.test(item) ? query.data?.items.find(isQuestionStack) : undefined);
  // Set once the review closes, so it navigates at most once: the refresh after an answer never
  // reads as a gone item, and an answer that lands after Later never moves the person again.
  const settled = useRef(false);
  // False once this screen is gone; a request it started cannot navigate from another screen.
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // True once this screen answered a Mail turn's question, which can end the turn's listing.
  const answered = useRef(false);
  const close = useRef((_: "done" | "gone" | "unchecked") => {});
  close.current = (reason) => {
    if (settled.current || !alive.current) return;
    settled.current = true;
    if (reason === "unchecked")
      actionToast("Couldn’t check this review").error({
        id: `work-items-${workspace}-${item}`,
        description: "Some review sources couldn’t be read. Try again shortly.",
      });
    else if (reason === "gone") actionToast(unavailableTitle).info(unavailableDetail);
    router.replace(reviewExit(workspace, returnTo) as Href);
  };
  const leave = () => close.current("done");
  // Only a successful read made on this screen can say the item is gone; a failed one keeps the
  // review open with its Retry.
  const missing = freshlyRead(query) && !found;
  const unchecked = missing && !!query.data?.unavailable;
  useEffect(() => {
    if (!missing) return;
    // A turn whose last question this screen answered is done, not gone.
    close.current(answered.current ? "done" : unchecked ? "unchecked" : "gone");
  }, [missing, unchecked]);
  if (!found || item.startsWith("mail-rule:")) return null;
  if (isQuestionStack(found))
    return (
      <MailQuestions
        first={item.startsWith("mail-question:") ? item.slice("mail-question:".length) : undefined}
        onAnswered={() => {
          answered.current = true;
          void query.refetch();
        }}
        onEmpty={leave}
      />
    );
  return (
    <ReviewCard item={found} onLater={leave}>
      {item.startsWith("attention:") ? (
        <AttentionAnswer
          item={found}
          workspace={workspace}
          onDone={leave}
          onGone={() => close.current("gone")}
        />
      ) : item.startsWith("mail-question:") ? (
        <QuestionAnswer id={item.slice("mail-question:".length)} onDone={leave} />
      ) : item.startsWith("mail-run:") ? (
        <MailQuestions
          onAnswered={() => {
            answered.current = true;
            void query.refetch();
          }}
          onEmpty={leave}
        />
      ) : (
        <ItemAction item={found} workspace={workspace} />
      )}
    </ReviewCard>
  );
}

/**
 * The open Mail questions (`/mail?view=questions`, inventory A-M5), each answerable in place.
 * With none waiting it says so once and leaves for the Mail decisions.
 */
export function MailQuestionsReview() {
  const query = useWorkItems("mail");
  const empty =
    freshlyRead(query) &&
    !!query.data &&
    !query.data.unavailable &&
    !query.data.items.some(asksInMail);
  // A Mail source that could not be read is reported with Retry, never shown as an empty list.
  const unchecked =
    freshlyRead(query) && !!query.data?.unavailable && !query.data.items.some(asksInMail);
  const said = useRef(false);
  // True once this screen answered a question, so an empty list is finished work, not news.
  const answered = useRef(false);
  const { refetch } = query;
  useEffect(() => {
    if (!empty || said.current) return;
    said.current = true;
    if (!answered.current)
      actionToast("No Mail questions").info("Nothing is waiting for your answer.");
    router.replace("/mail/decisions" as Href);
  }, [empty]);
  useEffect(() => {
    if (!unchecked) return;
    actionToast("Couldn’t check Mail questions").problem({
      id: "mail-questions-unchecked",
      description: "Mail couldn’t be read. Try again shortly.",
      action: { label: "Retry", onClick: () => void refetch() },
    });
    return () => void dismissToast("mail-questions-unchecked");
  }, [unchecked, refetch]);
  return (
    <MailQuestions
      onAnswered={() => {
        answered.current = true;
        void query.refetch();
      }}
      onEmpty={() => {
        // The person just finished or postponed them; the empty notice would only repeat that.
        said.current = true;
        router.replace("/mail/decisions" as Href);
      }}
    />
  );
}

/** The open Mail questions, always one at a time: the filing stack first, then any others. */
function MailQuestions({
  first,
  onAnswered,
  onEmpty,
}: {
  first?: string | undefined;
  onAnswered: () => void;
  /** Every filing question here was answered or left for later, and no other question waits. */
  onEmpty: () => void;
}) {
  const t = useTheme();
  const query = useWorkItems("mail");
  const [sorted, setSorted] = useState(false);
  // Filing cards left for later keep their item listed, so nothing else would end this visit.
  const done =
    sorted &&
    freshlyRead(query) &&
    !query.data?.unavailable &&
    !(query.data?.items ?? []).some(isQuestion);
  const report = useRef(onEmpty);
  report.current = onEmpty;
  useEffect(() => {
    if (done) report.current();
  }, [done]);
  const items = query.data?.items ?? [];
  const questions = items.filter(isQuestion);
  const top = questions[0];
  if (!sorted && items.some(isQuestionStack))
    return (
      <MailQuestionStack
        first={first}
        onChanged={onAnswered}
        onEmpty={() => (top ? setSorted(true) : onEmpty())}
        openConversation={openConversation}
      />
    );
  if (!top) return null;
  return (
    <View style={{ gap: 12 }}>
      <ReviewCard key={top.id} item={top}>
        <QuestionAnswer id={top.id.slice("mail-question:".length)} onDone={onAnswered} />
      </ReviewCard>
      {questions.length > 1 && (
        <Text style={{ color: t.secondary, fontSize: 13, textAlign: "center" }}>
          {questions.length - 1} more waiting
        </Text>
      )}
    </View>
  );
}

function ReviewCard({
  item,
  onLater,
  children,
}: {
  item: AgentAccessWorkItem;
  onLater?: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  const question = item.id.startsWith("mail-question:");
  return (
    <View
      style={{
        gap: 8,
        padding: 16,
        borderRadius: 14,
        backgroundColor: t.surface,
      }}
    >
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
        {item.title}
      </Text>
      {/* A question's card shows its own reason; its summary names internal account ids. */}
      {!question && <Text style={{ color: t.secondary }}>{item.summary}</Text>}
      {!question &&
        item.preview?.map((field) => (
          <View key={field.label} style={{ gap: 2 }}>
            <Text style={{ color: t.secondary, fontSize: 12 }}>{field.label}</Text>
            <Text style={{ color: t.ink }}>{field.value}</Text>
          </View>
        ))}
      {children}
      {onLater && <Button label="Later" onPress={onLater} />}
    </View>
  );
}

function Button({
  label,
  onPress,
  disabled = false,
  primary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: 12,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
        backgroundColor: primary ? t.ink : t.canvas,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? t.surface : t.ink, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

function undoOutcome(error: unknown) {
  if (error instanceof ApiClientError && error.status === 409) return "changed" as const;
  if (error instanceof ApiClientError && error.status === 404) return "refused" as const;
  return "failed" as const;
}

/** Resolve or dismiss one attention item against its loaded version, with a faithful Undo. */
function AttentionAnswer({
  item,
  workspace,
  onDone,
  onGone,
}: {
  item: AgentAccessWorkItem;
  workspace: ReviewWorkspace;
  onDone: () => void;
  /** The item's own fresh read found it no longer open. */
  onGone: () => void;
}) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const domain = item.domain ?? workspace;
  const id = item.id.slice("attention:".length);
  const current = useQuery({
    queryKey: ["decisions", owner, "attention", domain, id],
    queryFn: () => api.listAttentionItems({ domain, id, status: "open", limit: 1 }),
    enabled: !!owner,
    // The answer is written against this version, so a cached one is read again first.
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
  });
  useReadFailure(current, `attention-${owner}-${id}`, "Couldn’t load this item");
  const entry = current.data?.find((candidate) => candidate.id === id);
  // Resolved or dismissed elsewhere since the workspace read: the review closes as gone.
  const gone = freshlyRead(current) && !entry;
  const reportGone = useRef(onGone);
  reportGone.current = onGone;
  useEffect(() => {
    if (gone) reportGone.current();
  }, [gone]);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      client.invalidateQueries({ queryKey: [workspace, owner] }),
    ]);
  async function answer(status: "resolved" | "dismissed") {
    if (!entry || busy.current) return;
    busy.current = true;
    setPending(true);
    const toast = actionToast(status === "resolved" ? "Resolving…" : "Dismissing…").loading();
    try {
      const saved = await api.updateAttentionItem(domain, entry.id, {
        expectedVersion: entry.version,
        status,
      });
      if (!currentSession()) return void dismissToast(toast);
      confirmWithUndo(
        status === "resolved" ? "Marked resolved" : "Dismissed",
        { id: toast },
        {
          current: currentSession,
          revert: async () => {
            try {
              await api.updateAttentionItem(domain, saved.id, {
                expectedVersion: saved.version,
                status: "open",
              });
              await refresh();
              return "undone";
            } catch (error) {
              return undoOutcome(error);
            }
          },
        },
      );
      onDone();
      await refresh();
    } catch (error) {
      if (!currentSession()) return void dismissToast(toast);
      if (error instanceof ApiClientError && (error.status === 409 || error.status === 404)) {
        actionToast("Item changed").info({
          id: toast,
          description: "It changed since it loaded. Check the latest version.",
        });
        void current.refetch();
      } else
        actionToast("Couldn’t update this item").error({
          id: toast,
          description: "Nothing was confirmed. You can retry.",
        });
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  const disabled = !entry || pending || !freshlyRead(current);
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Button label="Dismiss" disabled={disabled} onPress={() => void answer("dismissed")} />
      <Button
        label="Mark resolved"
        primary
        disabled={disabled}
        onPress={() => void answer("resolved")}
      />
    </View>
  );
}

/** Answer one Mail stewardship question with one of its choices or a typed answer. */
function QuestionAnswer({ id, onDone }: { id: string; onDone: () => void }) {
  const { api, owner, currentSession } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const query = useQuery({
    queryKey: ["mail", owner, "question", id],
    queryFn: () => api.getMailQuestion(id),
    enabled: !!owner,
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
  });
  useReadFailure(query, `mail-question-${owner}-${id}`, "Couldn’t load this question");
  const question: MailStewardshipQuestion | undefined =
    query.data?.status === "open" ? query.data : undefined;
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  async function send(answer: string) {
    if (!question || busy.current || !answer) return;
    busy.current = true;
    setPending(true);
    const toast = actionToast("Sending answer…").loading();
    try {
      await api.answerMailQuestion(question.id, {
        answer,
        expectedVersion: question.version,
        generalize: false,
      });
      if (!currentSession()) return void dismissToast(toast);
      actionToast("Answer sent").success({ id: toast });
      setTyped("");
      onDone();
      await Promise.all([
        client.invalidateQueries({ queryKey: ["decisions", owner] }),
        client.invalidateQueries({ queryKey: ["today", owner] }),
        client.invalidateQueries({ queryKey: ["mail", owner] }),
      ]);
    } catch (error) {
      if (!currentSession()) return void dismissToast(toast);
      // An unknown outcome is never re-sent: the question is read again to show what was kept.
      actionToast("Couldn’t send answer").error({ id: toast, description: answerFailure(error) });
      // The controls stay off until the reread shows what was kept, so a cached version is not
      // sent again.
      await query.refetch();
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  if (!question) return null;
  // Answers are written against the version shown, so only a completed fresh read enables them.
  const locked = pending || !freshlyRead(query);
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: t.ink }}>{question.reason}</Text>
      {question.options.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {question.options.map((option) => (
            <Button
              key={option.value}
              label={option.label}
              disabled={locked}
              onPress={() => void send(option.value)}
            />
          ))}
        </View>
      ) : (
        <>
          <TextInput
            accessibilityLabel="Your answer"
            placeholder="Your answer"
            placeholderTextColor={t.secondary}
            value={typed}
            onChangeText={setTyped}
            maxLength={2000}
            style={{
              color: t.ink,
              backgroundColor: t.canvas,
              borderRadius: 8,
              padding: 8,
            }}
          />
          <Button
            label="Send answer"
            primary
            disabled={locked || !typed.trim()}
            onPress={() => void send(typed.trim())}
          />
        </>
      )}
      <Button label="Open conversation" onPress={() => openConversation(question.threadId)} />
    </View>
  );
}

/**
 * The browser opens a conversation at its canonical Mail address; native Mail reads no `thread`
 * key, so the iPhone hands it to the link opener, which reads and shows the conversation.
 */
function openConversation(threadId: string) {
  if (Platform.OS === "web") router.push(`/mail?thread=${threadId}` as Href);
  else offerLink({ kind: "conversation", id: threadId });
}

/** Keeps the review behind the opened screen, and says so when the link had to be recovered. */
function openAction(to: string) {
  const result = dispatch(to);
  router.push(result.href as Href);
  if (result.notice) actionToast("Open link").error(result.notice);
}

/** Any other item opens the screen its owner named, unless that is the decisions already shown. */
function ItemAction({
  item,
  workspace,
}: {
  item: AgentAccessWorkItem;
  workspace: ReviewWorkspace;
}) {
  const action = item.action;
  if (!action) return null;
  const target = dispatch(action.to).href;
  if (
    normalizedPath(new URL(target, "https://nohmi.invalid").pathname) === `/${workspace}/decisions`
  )
    return null;
  return <Button label={action.label} primary onPress={() => openAction(action.to)} />;
}
