import { applyTransactionReview, transactionReviewChoice } from "@personal-os/api-client/decisions";
import type { AgentAccessWorkItem, MailRuleAction, MailRulePreview } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { QueryFeedback } from "@/components/async-state";
import { ArrowRightIcon, FilterIcon } from "@/components/icons";
import { MutationFeedback } from "@/components/mutation-feedback";
import { SearchableSelect } from "@/components/searchable-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { api } from "../../api.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { FinanceContextualQuestionPage } from "../finances/contextual-question.js";
import { requireFinanceResult } from "../finances/position-material.js";
import { ReviewQuestion } from "../finances/review-page.js";
import { FinanceAgentReviewQueue } from "../finances/review-queue.js";
import { TransactionSummary } from "../finances/transaction-summary.js";
import {
  isTransferCategory,
  TransferDirection,
  useTransferFacts,
} from "../finances/transfer-facts";

import { MailStewardshipPage } from "../mail/stewardship-page.js";

type ActionsProps = { item: AgentAccessWorkItem; onChanged: () => Promise<void> };
export function ReviewActions({
  item,
  onChanged,
  editor,
}: ActionsProps & { editor?: "category" | "answer" | undefined }) {
  const id = item.id.split(":")[1] as string;
  if (item.id.startsWith("attention:"))
    return <AttentionActions item={item} onChanged={onChanged} />;
  if (item.id.startsWith("mail-rule:")) return <MailRuleActions id={id} onChanged={onChanged} />;
  if (item.id.startsWith("mail-run:") || item.id.startsWith("mail-questions:"))
    return <MailStewardshipPage embedded onChanged={onChanged} />;
  if (item.id.startsWith("mail-question:"))
    return <MailQuestionActions id={id} onChanged={onChanged} />;
  if (item.id.startsWith("finance-contextual:"))
    return <FinanceContextualQuestionPage id={id} onChanged={onChanged} />;
  if (item.id.startsWith("finance-action:"))
    return (
      <FinanceAgentReviewQueue
        {...(item.action?.to.includes("question=") ? { questionId: id } : { approvalId: id })}
        onChanged={onChanged}
      />
    );
  if (item.id.startsWith("finance-review:"))
    return item.action?.to.includes("/legacy") ? (
      <LegacyFinanceActions categoryOnly={editor === "category"} id={id} onChanged={onChanged} />
    ) : (
      <FinanceInboxActions categoryOnly={editor === "category"} id={id} onChanged={onChanged} />
    );
  return (
    <div className="grid gap-2">
      {item.action ? (
        <Button asChild variant="outline">
          <Link to={item.action.to}>{item.action.label}</Link>
        </Button>
      ) : null}
    </div>
  );
}

export function AttentionActions({
  item,
  onChanged,
  renderChoices,
}: ActionsProps & {
  renderChoices?: (resolve: () => void, dismiss: () => void, disabled: boolean) => ReactNode;
}) {
  const query = useQuery({
    queryKey: ["review-attention", item.domain, item.id],
    queryFn: () =>
      api.listAttentionItems({
        domain: item.domain ?? "mail",
        id: item.id.slice("attention:".length),
        status: "open",
        limit: 1,
      }),
  });
  const current = query.data?.find((entry) => `attention:${entry.id}` === item.id);
  const mutation = useFeedbackMutation({
    feedback: { action: "update this attention item", safeToRetry: false, form: false },
    mutationFn: (status: "resolved" | "dismissed") => {
      if (!current || !item.domain) throw new Error("Reload this item before responding.");
      return api.updateAttentionItem(item.domain, current.id, {
        expectedVersion: current.version,
        status,
      });
    },
    onSuccess: onChanged,
  });
  return (
    <div className="grid gap-3">
      <QueryFeedback query={query} title="Couldn’t load the current item." />
      <MutationFeedback feedback={mutation.feedback} />
      {renderChoices ? (
        renderChoices(
          () => mutation.mutate("resolved"),
          () => mutation.mutate("dismissed"),
          !current || mutation.isPending || query.isError,
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={!current || mutation.isPending || query.isError}
            onClick={() => mutation.mutate("resolved")}
          >
            Mark resolved
          </Button>
          <Button
            disabled={!current || mutation.isPending || query.isError}
            variant="outline"
            onClick={() => mutation.mutate("dismissed")}
          >
            Dismiss
          </Button>
        </div>
      )}
      {!current && !query.isPending && !query.isError ? (
        <p>This item is no longer available. Check its status to continue.</p>
      ) : null}
    </div>
  );
}

function ruleActionText(action: MailRuleAction, labels: Map<string, string>) {
  const verbs = {
    mark_read: "Mark as read",
    archive: "Archive",
    star: "Star",
    trash: "Move to Trash",
    add_label: `Apply “${labels.get(action.mailboxId ?? "") ?? "Unknown label"}”`,
  };
  const timing = action.afterDays
    ? `after ${action.afterDays} ${action.afterDays === 1 ? "day" : "days"}`
    : "right away";
  return `${verbs[action.type]} ${timing}${action.type === "trash" ? " (recoverable)" : ""}`;
}

export function MailRuleActions({
  id,
  onChanged,
  renderCard,
}: {
  id: string;
  onChanged: ActionsProps["onChanged"];
  renderCard?: (
    name: string,
    evidence: ReactNode,
    activate: () => void,
    activationDisabled: boolean,
  ) => ReactNode;
}) {
  const preview = useQuery({
    queryKey: ["mail-rule-preview", id],
    queryFn: () => api.previewSavedMailRule(id),
  });
  const profile = useQuery({
    queryKey: ["assistant-setup-status"],
    queryFn: api.getAssistantSetupStatus,
  });
  const rules = useQuery({ queryKey: ["mail-rules"], queryFn: api.listMailRules });
  const accounts = useQuery({ queryKey: ["mail-setup-context"], queryFn: api.getMailSetupContext });
  const accountNames = new Map(
    accounts.data?.accounts.map((account) => [account.accountId, account.email ?? account.label]) ??
      [],
  );
  const labels = new Map(
    accounts.data?.accounts.flatMap((account) =>
      (account.mailboxes ?? []).map((box) => [box.id, box.name] as const),
    ),
  );
  const rule = rules.data?.find((rule) => rule.id === id);
  const activeProfile =
    profile.data?.domains.find((entry) => entry.domain === "mail")?.profileStatus === "active";
  const mutation = useFeedbackMutation({
    feedback: { action: "activate this mail rule", safeToRetry: false, form: false },
    mutationFn: (value: MailRulePreview | undefined) => {
      if (!value || value.ruleVersion === null)
        throw new Error("Refresh the preview before activating.");
      return api.activateMailRule(id, {
        expectedCandidateIds: value.candidates.map((candidate) => candidate.id),
        expectedPreviewFingerprint: value.fingerprint,
        expectedPreviewedAt: value.previewedAt,
        expectedVersion: value.ruleVersion,
      });
    },
    onSuccess: onChanged,
  });
  const evidence = (
    <div className="grid gap-3">
      <QueryFeedback query={preview} title="Couldn’t load current rule matches." />
      <QueryFeedback query={profile} title="Couldn’t verify Mail’s profile." />
      <QueryFeedback query={rules} title="Couldn’t load current rule scope." />
      <QueryFeedback query={accounts} title="Couldn’t load rule accounts." />
      <MutationFeedback feedback={mutation.feedback} />
      {preview.data ? (
        <>
          {!renderCard && <h3 className="font-medium">{rule?.name ?? "Mail rule"}</h3>}
          {rule && (
            <ItemGroup aria-label="Rule logic">
              <Item size="xs" variant="muted" role="listitem">
                <ItemMedia variant="icon" aria-hidden>
                  <FilterIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>If</ItemTitle>
                  <p className="text-sm [overflow-wrap:anywhere]">
                    {
                      {
                        any: "Sender, subject or preview",
                        sender: "Sender",
                        subject: "Subject",
                        snippet: "Message preview",
                      }[rule.condition.field]
                    }{" "}
                    {rule.condition.operator.replaceAll("_", " ")} “{rule.condition.value}”
                  </p>
                </ItemContent>
              </Item>
              <Item size="xs" variant="muted" role="listitem">
                <ItemMedia variant="icon" aria-hidden>
                  <ArrowRightIcon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>Then</ItemTitle>
                  {rule.actions.map((action) => (
                    <p className="text-sm [overflow-wrap:anywhere]" key={JSON.stringify(action)}>
                      {ruleActionText(action, labels)}
                    </p>
                  ))}
                </ItemContent>
              </Item>
            </ItemGroup>
          )}
          <div className="grid gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {rule && (
              <p>
                {rule.sourceIds.length
                  ? rule.sourceIds.map((id) => accountNames.get(id) ?? "Unknown account").join(", ")
                  : "No account selected"}
              </p>
            )}
            <p>
              {preview.data.matchedCount} of {preview.data.scannedCount} recent conversations match
              {preview.data.matchedCount === 1 ? "es" : ""}. Applies to future mail too.
            </p>
            {preview.data.window.truncated && (
              <p>Only the latest {preview.data.window.limit} were checked.</p>
            )}
          </div>
          {preview.data.candidates.length > 0 && (
            <details open={renderCard ? undefined : true}>
              <summary className="cursor-pointer text-sm">
                See matches ({preview.data.candidates.length})
              </summary>
              <ul className="grid gap-2 text-sm">
                {preview.data.candidates.map((candidate) => (
                  <li key={candidate.id} className="rounded-lg bg-secondary p-3">
                    <strong className="block">{candidate.subject || "(No subject)"}</strong>
                    {candidate.from.address} ·{" "}
                    {accountNames.get(candidate.accountId) ?? "Unknown account"}
                    <span className="block text-muted-foreground">
                      {candidate.actions.map((action) => (
                        <span className="block" key={JSON.stringify(action)}>
                          {ruleActionText(action, labels)} · {action.due ? "Due now" : "Waiting"}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      ) : (
        <p role="status">Checking current matches…</p>
      )}
      {profile.isSuccess && !activeProfile ? (
        <p className="text-sm">Activate your Mail profile first</p>
      ) : null}
    </div>
  );
  const activationDisabled =
    !preview.data ||
    preview.isError ||
    !rule ||
    rule.version !== preview.data.ruleVersion ||
    rules.isError ||
    accounts.isError ||
    accounts.isPending ||
    profile.isError ||
    !activeProfile ||
    preview.data.ruleVersion === null ||
    mutation.isPending;
  const activate = () => mutation.mutate(preview.data);
  if (renderCard)
    return renderCard(rule?.name ?? "mail rule", evidence, activate, activationDisabled);
  return (
    <div className="grid gap-3">
      {evidence}
      <Button disabled={activationDisabled} onClick={activate}>
        Turn on rule
      </Button>
    </div>
  );
}

function MailQuestionActions({
  id,
  onChanged,
}: {
  id: string;
  onChanged: ActionsProps["onChanged"];
}) {
  const query = useQuery({
    queryKey: ["review-mail-question", id],
    queryFn: () => api.getMailQuestion(id),
  });
  const question = query.data?.status === "open" ? query.data : undefined;
  const [answer, setAnswer] = useState("");
  const mutation = useFeedbackMutation({
    feedback: { action: "answer this Mail question", safeToRetry: false, form: false },
    mutationFn: (value: string) => {
      if (!question) throw new Error("This question is unavailable.");
      return api.answerMailQuestion(question.id, {
        answer: value,
        expectedVersion: question.version,
        generalize: false,
      });
    },
    onSuccess: async () => {
      await query.refetch();
      setAnswer("");
      await onChanged();
    },
  });
  return (
    <div className="grid gap-3">
      <QueryFeedback query={query} title="Couldn’t load the Mail question." />
      <MutationFeedback feedback={mutation.feedback} />
      {question ? (
        <>
          <p>{question.reason}</p>
          {question.options.length ? (
            <div className="flex flex-wrap gap-2">
              {question.options.map((option) => (
                <Button
                  key={option.value}
                  disabled={mutation.isPending}
                  onClick={() => mutation.mutate(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
          ) : (
            <>
              <Input
                aria-label="Your answer"
                value={answer}
                onChange={(event) => setAnswer(event.target.value)}
              />
              <Button
                disabled={!answer.trim() || mutation.isPending}
                onClick={() => mutation.mutate(answer.trim())}
              >
                Save answer
              </Button>
            </>
          )}
        </>
      ) : (
        <p className="text-sm">
          {query.isPending
            ? "Loading questions…"
            : "No open question is available. Check status after addressing the reported blocker."}
        </p>
      )}
    </div>
  );
}

function FinanceInboxActions({
  categoryOnly,
  id,
  onChanged,
}: {
  categoryOnly: boolean;
  id: string;
  onChanged: ActionsProps["onChanged"];
}) {
  const query = useQuery({
    queryKey: ["finance-inbox"],
    queryFn: async () => requireFinanceResult(await api.getFinanceInbox()),
  });
  const review = query.data?.data.find((item) => item.id === id);
  return (
    <>
      <QueryFeedback query={query} title="Couldn’t load the financial decision." />
      {review ? (
        <ReviewQuestion
          initialResolution={categoryOnly ? "classify_transaction" : "clarify"}
          review={review}
          prompt={
            review.prompt ??
            (query.data?.communication.nextQuestion?.id === id
              ? query.data.communication.nextQuestion.prompt
              : "What should we know about this item?")
          }
          headline=""
          onResponse={() => {
            void query.refetch();
            void onChanged();
          }}
        />
      ) : (
        <p>
          {query.isPending
            ? "Loading decision…"
            : "This decision is no longer available. Check status to continue."}
        </p>
      )}
    </>
  );
}

function LegacyFinanceActions({
  categoryOnly,
  id,
  onChanged,
}: {
  categoryOnly: boolean;
  id: string;
  onChanged: ActionsProps["onChanged"];
}) {
  const query = useQuery({
    queryKey: ["review-finance-legacy", id],
    queryFn: () => api.getFinanceReviewQueue(50, id),
  });
  const categories = useQuery({
    queryKey: ["finance-categories"],
    queryFn: api.getFinanceCategories,
  });
  const [category, setCategory] = useState("");
  const review = query.data?.find((item) => item.id === id && item.status !== "resolved");
  const choice = review && transactionReviewChoice(review);
  const transfer = choice?.transfer;
  const facts = useTransferFacts(transfer ? review?.transaction : undefined);
  const { direction } = facts;
  const mutation = useFeedbackMutation({
    feedback: { action: "resolve this transaction review", safeToRetry: false, form: false },
    mutationFn: (action: "approve" | "confirm_transfer" | "recategorize") => {
      if (!review) throw new Error("Reload this decision.");
      return applyTransactionReview(
        api,
        review,
        action === "recategorize" ? { categoryId: category, direction } : undefined,
      );
    },
    onSuccess: onChanged,
  });
  return (
    <div className="grid gap-3">
      <QueryFeedback query={query} title="Couldn’t load this transaction." />
      <QueryFeedback query={categories} title="Couldn’t load categories." />
      <MutationFeedback feedback={mutation.feedback} />
      {choice?.protectedBreakdown ? (
        <p>This transaction has a breakdown. Review its allocations before changing categories.</p>
      ) : choice?.requiresContext && review ? (
        <>
          <TransactionSummary transaction={review.transaction} />
          <p>{review.rationale || review.reason.replaceAll("_", " ")}</p>
        </>
      ) : review ? (
        <>
          <TransactionSummary
            transaction={
              transfer
                ? {
                    ...review.transaction,
                    direction: direction ?? review.transaction.direction,
                    currencyCode: facts.currencyCode,
                  }
                : review.transaction
            }
          />
          <div className="grid gap-3">
            <div>
              <h3 className="font-medium">Label this transaction</h3>
              {review.rationale ? (
                <p className="mt-1 text-sm text-muted-foreground">{review.rationale}</p>
              ) : null}
            </div>
            <div className="min-w-0 rounded-lg bg-secondary p-3">
              <label className="mb-2 block text-xs text-muted-foreground" htmlFor="review-category">
                Category
              </label>
              <SearchableSelect
                id="review-category"
                label="Category"
                value={category}
                onValueChange={setCategory}
                options={(categories.data ?? [])
                  .filter((entry) => !transfer || !isTransferCategory(entry))
                  .map((entry) => ({
                    value: entry.id,
                    label: entry.name,
                  }))}
                disabled={mutation.isPending || categories.isPending || categories.isError}
                placeholder="Choose a category"
              />
              {transfer && !direction && <TransferDirection facts={facts} />}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                !category ||
                (transfer && !direction) ||
                mutation.isPending ||
                query.isError ||
                categories.isError
              }
              onClick={() => mutation.mutate("recategorize")}
            >
              Save category
            </Button>
            {categoryOnly ? null : review.reason === "possible_transfer" ? (
              <Button
                disabled={mutation.isPending || query.isError}
                onClick={() => mutation.mutate("confirm_transfer")}
              >
                Confirm transfer
              </Button>
            ) : choice?.category ? (
              <Button
                disabled={mutation.isPending || query.isError}
                onClick={() => mutation.mutate("approve")}
              >
                Approve category
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <p>
          {query.isPending
            ? "Loading transaction…"
            : "This decision is unavailable. Check status to continue."}
        </p>
      )}
    </div>
  );
}
