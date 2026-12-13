import {
  type AgentAccessWorkItem,
  type FinanceReviewResolution,
  financeReviewResolutionSchema,
  idSchema,
} from "@personal-os/domain";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useRef, useState } from "react";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { ArrowRightIcon } from "@/components/icons";
import { MutationFeedback } from "@/components/mutation-feedback";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Textarea } from "@/components/ui/textarea";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { requireFinanceResult } from "../finances/position-material";
import { TransactionSummary } from "../finances/transaction-summary";
import { ReviewActions } from "./review-actions";
import {
  CompactSwipeDecisionCard,
  type DecisionChoice,
  SwipeDecisionCard,
} from "./swipe-decision-card";

type Transaction = ComponentProps<typeof TransactionSummary>["transaction"];
type Decision = {
  title: string;
  transactions: Transaction[];
  proposal: string[];
  reason?: string | null | undefined;
  accept?: (key: string) => Promise<unknown>;
  decline?: (key: string) => Promise<unknown>;
  editor?: "category" | "answer";
};

async function transactions(ids: (string | null | undefined)[]) {
  const valid = [...new Set(ids.filter((id): id is string => idSchema.safeParse(id).success))];
  return Promise.all(
    valid.map(async (id) => requireFinanceResult(await api.getFinanceTransaction(id)).data),
  );
}

async function answerCase(
  id: string,
  resolution: FinanceReviewResolution,
  answer: string,
  key: string,
) {
  return requireFinanceResult(
    await api.answerFinanceReview(id, { resolution, answer, idempotencyKey: key }),
  );
}

async function loadDecision(
  item: AgentAccessWorkItem,
  client: QueryClient,
  userId: string,
): Promise<Decision> {
  const id = item.id.split(":")[1];
  if (!id) throw Error("Missing review ID");
  const decline = (key: string) =>
    answerCase(id, { type: "dismiss", rationale: "Declined in review." }, "Decline", key);
  if (item.id.startsWith("finance-contextual:")) {
    const result = await api.getFinanceContextualQuestion(id);
    if (result.state !== "available" || result.question.status !== "open")
      throw Error("This question is no longer open.");
    const { question } = result;
    return {
      title: question.prompt,
      transactions: await transactions([question.transactionId]),
      proposal: [],
      editor: "answer",
    };
  }
  if (item.id.startsWith("finance-action:")) {
    if (item.action?.to.includes("question=")) {
      const question = (await api.listFinanceQuestions(50, id)).find((q) => q.id === id);
      if (!question) throw Error("This question is no longer open.");
      return {
        title: question.prompt,
        reason: question.why,
        proposal: [],
        editor: "answer",
        transactions: await transactions(
          question.sourceRefs
            .filter((r) => r.sourceType === "finance_transaction")
            .map((r) => r.remoteId),
        ),
      };
    }
    const review = (await api.listFinanceActionReviews(50, id)).find(
      (r) => r.id === id && r.status === "pending",
    );
    if (!review) throw Error("This proposal is no longer open.");
    return {
      title: "Apply this change?",
      transactions: await transactions([
        ...review.changes
          .filter((c) => ["finance_transaction", "transaction"].includes(c.entityType))
          .map((c) => c.entityId),
        ...review.sourceRefs
          .filter((r) => r.sourceType === "finance_transaction")
          .map((r) => r.remoteId),
      ]),
      proposal: review.changes.map((c) => c.summary),
      reason: [review.rationale, ...review.assumptions].filter(Boolean).join(" "),
      accept: () => api.approveFinanceActionReview(id),
      decline: () => api.dismissFinanceActionReview(id),
    };
  }
  if (item.action?.to.includes("/legacy")) {
    const review = (await api.getFinanceReviewQueue(50, id)).find(
      (r) => r.id === id && r.status !== "resolved",
    );
    if (!review) throw Error("This transaction review is no longer open.");
    const tx = review.transaction;
    const transfer = review.reason === "possible_transfer";
    const category = tx.categoryId ? tx.category : review.suggestedCategory?.name;
    const split = Boolean(tx.allocations?.length);
    const ready = transfer || (category && !split);
    return {
      title: transfer
        ? "Mark as a transfer?"
        : ready
          ? "Use this category?"
          : "Which category fits?",
      transactions: [tx],
      proposal: transfer
        ? ["Record this entry as a transfer between your accounts."]
        : ready
          ? [category ?? ""]
          : [],
      reason: review.rationale,
      editor: "category",
      decline,
      ...(ready
        ? {
            accept: () =>
              api.resolveFinanceReview(id, {
                action: transfer ? "confirm_transfer" : "approve",
                expectedTransactionUpdatedAt: tx.updatedAt,
                learnMerchant: "never",
                rationale: null,
              }),
          }
        : {}),
    };
  }
  const inbox = await client.fetchQuery({
    queryKey: ["finance-inbox", userId],
    queryFn: async () => requireFinanceResult(await api.getFinanceInbox()),
    staleTime: 30000,
  });
  const review = inbox.data.find((r) => r.id === id && r.status !== "resolved");
  if (!review) throw Error("This review is no longer open.");
  const parsed = financeReviewResolutionSchema.safeParse(review.proposedResolution);
  const resolution = parsed.data;
  const txs = review.context ? [review.context] : await transactions([review.transactionId]);
  const base: Decision = {
    title: review.prompt ?? "What should nohmi know?",
    transactions: txs,
    proposal: [],
    decline,
    editor: "answer",
  };
  if (!resolution) return base;
  let proposal: string;
  if ("categoryId" in resolution) {
    const categories = await client.fetchQuery({
      queryKey: ["finance-categories", userId],
      queryFn: () => api.getFinanceCategories(),
      staleTime: 30000,
    });
    const category = categories.find((c) => c.id === resolution.categoryId);
    if (!category) return base;
    proposal = category.name;
    base.title = "Use this category?";
    base.editor = "category";
    if (resolution.type === "classify_transaction") base.reason = resolution.meaning;
  } else if (resolution.type === "link_transactions") {
    base.transactions.push(...(await transactions([resolution.relatedTransactionId])));
    proposal = `Link these entries as a ${resolution.relationship}.`;
    base.title = "Link these transactions?";
  } else if (resolution.type === "update_profile") {
    const changes = Object.entries(resolution.changes).map(
      ([field, value]) =>
        `${field.replaceAll("_", " ")} → ${typeof value === "string" ? value : JSON.stringify(value)}`,
    );
    if (!changes.length) return base;
    return {
      ...base,
      title: "Update your finance preferences?",
      proposal: changes,
      accept: (key) => answerCase(id, resolution, "Accept proposed preferences", key),
    };
  } else if (resolution.type === "clarify") {
    proposal = resolution.clarification;
    base.title = "Save this note?";
  } else if (resolution.type === "dismiss") {
    // Declining a proposed dismissal must keep the review open for a different answer.
    proposal = resolution.rationale;
    base.title = "Dismiss this review?";
    delete base.decline;
  } else return base;
  return {
    ...base,
    proposal: [proposal],
    accept: (key) => answerCase(id, resolution, proposal, key),
  };
}

type Props = Pick<ComponentProps<typeof SwipeDecisionCard>, "replyRef" | "disabled"> & {
  item: AgentAccessWorkItem;
  compact?: { defer: DecisionChoice; details: () => void };
  userId: string;
  onChanged: () => Promise<void>;
};
export function FinanceDecisionCard({ item, userId, onChanged, compact, ...card }: Props) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<"editor" | "note" | null>(null);
  const [note, setNote] = useState("");
  const command = useRef({ signature: "", key: "" });
  const query = useQuery({
    queryKey: ["finance-card", userId, item.id, item.updatedAt],
    queryFn: () => loadDecision(item, client, userId),
    staleTime: 30000,
  });
  const decision = query.data;
  async function refresh() {
    setEditing(null);
    setNote("");
    await Promise.all([
      onChanged(),
      ...[
        "finance-card",
        "finance-inbox",
        "review-finance-legacy",
        "finance-action-reviews",
        "finance-status",
        "finance-transactions",
      ].map((key) => client.invalidateQueries({ queryKey: [key] })),
    ]);
  }
  const mutation = useFeedbackMutation({
    feedback: { action: "save this decision", safeToRetry: false, form: false },
    mutationFn: async (side: "accept" | "decline") => {
      const run = decision?.[side];
      if (!run) throw Error("Refresh this decision.");
      const signature = JSON.stringify([item.id, item.updatedAt, decision.proposal, side]);
      if (command.current.signature !== signature)
        command.current = { signature, key: crypto.randomUUID() };
      await run(command.current.key);
    },
    onSuccess: refresh,
  });
  const saveNote = useFeedbackMutation({
    feedback: { action: "save this note", safeToRetry: false, form: true },
    mutationFn: async () => {
      const text = note.trim();
      const signature = JSON.stringify([item.id, item.updatedAt, "note", text]);
      if (command.current.signature !== signature)
        command.current = { signature, key: crypto.randomUUID() };
      return answerCase(
        item.id.slice("finance-review:".length),
        { type: "clarify", clarification: text },
        text,
        command.current.key,
      );
    },
    onSuccess: refresh,
  });
  if (compact) {
    const tx = decision?.transactions[0];
    const category = decision?.proposal[0];
    const title =
      decision?.title === "Use this category?" && category
        ? `Use ${category}?`
        : (decision?.title ?? item.title);
    const summary = tx
      ? [
          tx.merchant,
          tx.direction === "income" ? "In" : tx.direction === "transfer" ? "Transfer" : "Out",
          new Intl.NumberFormat(
            undefined,
            tx.currencyCode
              ? { style: "currency", currency: tx.currencyCode }
              : { minimumFractionDigits: 2 },
          ).format(tx.amount),
          tx.date,
          ...(tx.pending ? ["Pending"] : []),
        ].join(" · ")
      : (item.preview?.find((field) => field.label === "Transaction")?.value ?? item.summary);
    // Only act directly on a single, fully identified proposal. Multiple changes,
    // free-form answers and ambiguous records keep their domain confirmation.
    const direct =
      decision?.accept &&
      item.id.startsWith("finance-review:") &&
      decision.decline &&
      tx?.currencyCode &&
      decision.transactions.length === 1 &&
      decision.proposal.length === 1 &&
      (decision.title === "Use this category?" || decision.title === "Mark as a transfer?") &&
      !!tx.merchant.trim() &&
      !query.isError;
    return (
      <CompactSwipeDecisionCard
        {...compact}
        domain="finances"
        title={title}
        summary={summary}
        disabled={card.disabled || mutation.isPending || query.isFetching}
        binary={Boolean(direct)}
        primary={
          direct
            ? { label: "Yes", run: () => mutation.mutate("accept") }
            : { label: "Review", run: compact.details }
        }
        secondary={
          direct ? { label: "Decline", run: () => mutation.mutate("decline") } : compact.defer
        }
      />
    );
  }
  const editorLabel = decision?.editor === "category" ? "Choose category" : "Add info";
  return (
    <>
      <QueryFeedback query={query} title="Couldn’t load this finance decision." />
      <MutationFeedback feedback={mutation.feedback} />
      <SwipeDecisionCard
        {...card}
        domain="finances"
        title={decision?.title ?? "Finance decision"}
        summary=""
        decisionId={JSON.stringify([item.id, item.updatedAt, decision?.proposal])}
        binary={Boolean(decision?.accept && decision.decline)}
        disabled={card.disabled || !decision || query.isError || mutation.isPending}
        primary={
          decision?.accept
            ? { label: "Accept", run: () => mutation.mutate("accept") }
            : { label: editorLabel, run: () => setEditing("editor") }
        }
        primaryOnly={!decision?.decline}
        secondary={
          decision?.decline
            ? {
                label: decision.accept ? "Decline" : "Dismiss",
                run: () => mutation.mutate("decline"),
              }
            : { label: "", disabled: true, run: () => {} }
        }
      >
        {decision && (
          <div className="grid min-w-0 gap-2 [overflow-wrap:anywhere]">
            {decision.transactions.map((tx) => (
              <TransactionSummary
                key={"id" in tx ? String(tx.id) : JSON.stringify(tx)}
                transaction={tx}
              />
            ))}
            {!!decision.proposal.length && (
              <ItemGroup aria-label="Proposed change">
                <Item size="xs">
                  <ItemMedia variant="icon" aria-hidden>
                    <ArrowRightIcon />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>Proposed change</ItemTitle>
                    {decision.proposal.map((line) => (
                      <p className="text-sm" key={line}>
                        {line}
                      </p>
                    ))}
                  </ItemContent>
                </Item>
              </ItemGroup>
            )}
            {decision.reason && <p className="text-xs text-muted-foreground">{decision.reason}</p>}
            <div className="flex flex-wrap gap-1">
              {decision.editor === "category" && item.id.startsWith("finance-review:") && (
                <Button size="sm" variant="ghost" onClick={() => setEditing("note")}>
                  Add info
                </Button>
              )}
              {decision.editor && decision.accept && (
                <Button size="sm" variant="ghost" onClick={() => setEditing("editor")}>
                  {editorLabel}
                </Button>
              )}
            </div>
          </div>
        )}
      </SwipeDecisionCard>
      <ResponsiveDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open && !saveNote.isPending) setEditing(null);
        }}
      >
        <ResponsiveDialogContent className="flex min-h-0 flex-col overflow-hidden sm:max-w-xl">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {editing === "note" ? "Add info" : editorLabel}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{decision?.title}</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {editing === "note" ? (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (note.trim() && !saveNote.isPending) saveNote.mutate();
                }}
              >
                <Textarea
                  aria-label="Transaction note"
                  placeholder="What should nohmi know?"
                  value={note}
                  maxLength={1000}
                  onChange={(event) => setNote(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  The review stays open for a follow-up.
                </p>
                <MutationFeedback feedback={saveNote.feedback} />
                <Button disabled={!note.trim() || saveNote.isPending}>Save note</Button>
              </form>
            ) : (
              <ReviewActions item={item} onChanged={refresh} editor={decision?.editor} />
            )}
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
