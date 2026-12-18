import {
  applyTransactionReview,
  recordFinanceChoice,
  transactionReviewChoice,
} from "@personal-os/api-client/decisions";
import {
  type AgentAccessWorkItem,
  type FinanceInboxCase,
  type FinanceReviewCase,
  financeReviewResolutionSchema,
} from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import {
  isTransferCategory,
  TransferDirection,
  useTransferFacts,
} from "../finances/transfer-facts";
import { SwipeDecisionCard } from "./swipe-decision-card";

type Props = {
  item: AgentAccessWorkItem;
  userId: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
};
export function ChatFinanceReview({ item, userId, ...props }: Props) {
  const id = item.id.slice("finance-review:".length);
  const legacy = item.action?.to.includes("/legacy");
  const query = useQuery({
    queryKey: ["finance-chat-review", userId, id, item.updatedAt, legacy],
    queryFn: async () => {
      if (legacy)
        return (
          (await api.getFinanceReviewQueue(1, id)).find(
            (r) => r.id === id && r.status !== "resolved",
          ) ?? null
        );
      const row = await api.getFinanceReviewHistoryItem(id);
      if (
        row.id !== id ||
        row.archived ||
        !row.economicEventId ||
        (row.status !== "open" && row.status !== "deferred")
      )
        return null;
      return { ...row, economicEventId: row.economicEventId };
    },
    staleTime: 30000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const review = query.data;
  if (!review || query.isError)
    return (
      <div className="flex items-center gap-1 text-sm">
        <span className="line-clamp-2">
          {item.preview?.find((f) => f.label === "Transaction")?.value || item.title}
        </span>
        {!query.isFetching && (
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
            Refresh
          </Button>
        )}
      </div>
    );
  return (
    <FinanceChoice
      key={"transaction" in review ? review.transaction.updatedAt : review.revision}
      review={review}
      {...props}
      userId={userId}
      disabled={props.disabled || query.isFetching}
    />
  );
}

function FinanceChoice({
  review,
  userId,
  disabled,
  onChanged,
}: Omit<Props, "item"> & { review: FinanceReviewCase | FinanceInboxCase }) {
  const legacy = "transaction" in review ? review : null;
  const inbox = "economicEventId" in review ? review : null;
  const tx = legacy?.transaction ?? inbox?.context;
  const choice = legacy && transactionReviewChoice(legacy);
  const transfer = choice?.transfer ?? false;
  const facts = useTransferFacts(legacy?.transaction);
  const accounts = useQuery({
    queryKey: ["finance-accounts"],
    queryFn: () => api.listFinanceAccounts(),
    enabled: !!legacy,
    staleTime: 300000,
    retry: false,
  });
  const account =
    inbox?.context?.accountName ??
    accounts.data?.accounts.find((a) => a.id === tx?.accountId)?.name;
  const proposal = financeReviewResolutionSchema.safeParse(inbox?.proposedResolution).data;
  const suggested = proposal && "categoryId" in proposal ? proposal : null;
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const categories = useQuery({
    queryKey: ["finance-categories", userId],
    queryFn: () => api.getFinanceCategories(),
    staleTime: 60000,
    retry: false,
    enabled:
      editing || !!suggested || (!transfer && (!!legacy || inbox?.reason === "category_ambiguity")),
  });
  const options = (categories.data ?? []).filter((c) => !transfer || !isTransferCategory(c));
  const chosen = options.find((c) => c.id === category);
  const requiresContext = choice?.requiresContext;
  const existing = choice?.category;
  const proposed = requiresContext
    ? null
    : (existing ?? options.find((c) => c.id === suggested?.categoryId)?.name);
  const binary = !requiresContext && (transfer || !!proposed);
  const editor = editing || !binary;
  const classify =
    !requiresContext && (!!legacy || !!suggested || inbox?.reason === "category_ambiguity");
  const save = useFeedbackMutation({
    feedback: { action: "save this finance decision", safeToRetry: false, form: false },
    retry: false,
    mutationFn: async () => {
      if (legacy && !requiresContext) {
        if (editor && !chosen) throw Error("Check this category.");
        await applyTransactionReview(
          api,
          legacy,
          editor && chosen ? { categoryId: chosen.id, direction: facts.direction } : undefined,
        );
        return;
      }
      // A multi-category or reimbursable breakdown can receive context,
      // but a single yes/no must never erase it.
      const target = inbox ?? (await api.getFinanceReviewHistoryItem(review.id));
      if (
        target.id !== review.id ||
        ("archived" in target && target.archived) ||
        target.status === "resolved" ||
        !target.revision ||
        !target.context?.revision ||
        (legacy &&
          (target.transactionId !== legacy.transaction.id ||
            target.context.accountId !== legacy.transaction.accountId ||
            target.context.amount !== legacy.transaction.amount ||
            target.context.date !== legacy.transaction.date))
      )
        throw Error("Refresh this decision.");
      const resolution = !editor
        ? suggested
        : classify && chosen
          ? { type: "confirm_classification" as const, categoryId: chosen.id }
          : { type: "clarify" as const, clarification: note.trim() };
      if (!resolution || (editor && classify && !chosen)) throw Error("Check this answer.");
      const outcome = await recordFinanceChoice(
        api,
        { id: target.id, revision: target.revision, transaction: target.context },
        resolution,
        resolution.type === "clarify"
          ? resolution.clarification
          : `Use ${editor ? chosen?.name : proposed}`,
        resolution.type === "clarify"
          ? "note"
          : editor
            ? `category:${resolution.categoryId}`
            : "accept",
      );
      if (outcome !== "applied") throw Error("Couldn’t confirm this answer.");
    },
    onSuccess: onChanged,
  });
  const currency = facts.currencyCode ?? tx?.currencyCode;
  const amount = tx
    ? new Intl.NumberFormat(
        undefined,
        currency ? { style: "currency", currency } : { minimumFractionDigits: 2 },
      ).format(tx.amount)
    : "";
  const ready =
    !editor ||
    (classify
      ? !!chosen && !categories.isError && (!transfer || !!facts.direction)
      : !!note.trim());
  const title = choice?.protectedBreakdown
    ? "Add context · Keep breakdown"
    : editor
      ? classify
        ? "Choose a category"
        : (inbox?.prompt ??
          (legacy ? `Add context · ${legacy.reason.replaceAll("_", " ")}` : "Add context"))
      : transfer
        ? "Between your accounts?"
        : `Use ${proposed}?`;
  const busy = disabled || save.isPending;
  return (
    <SwipeDecisionCard
      key={String(editor)}
      domain="finances"
      title={title}
      summary=""
      disabled={busy}
      binary={!editor}
      primaryOnly={editor && !binary}
      primary={{
        label: editor ? (classify ? "Save category" : "Save note") : "Yes",
        disabled: !ready || (transfer && facts.checking),
        run: () => save.mutate(),
      }}
      secondary={{ label: editor ? "Back" : "No", run: () => setEditing(!editor) }}
    >
      <div className="chat-transaction grid gap-1 text-xs">
        {tx && (
          <>
            <div className="flex items-center gap-2 font-medium text-sm">
              <span className="min-w-0 flex-1 truncate" title={tx.merchant}>
                {tx.merchant}
              </span>
              <span className="tabular-nums">
                {amount}
                {!currency && !facts.checking && " · Currency unknown"}
              </span>
            </div>
            <div className="flex items-center gap-1 text-muted-foreground">
              {account && (
                <span className="min-w-0 flex-1 truncate" title={account}>
                  {account}
                </span>
              )}
              <span>
                {tx.date}
                {tx.pending ? " · Pending" : ""} ·{" "}
              </span>
              {legacy ? (
                <TransferDirection facts={facts} />
              ) : tx.direction === "transfer" ? (
                "Transfer"
              ) : tx.direction === "income" ? (
                "Money in"
              ) : (
                "Money out"
              )}
            </div>
          </>
        )}
        {editor &&
          (classify ? (
            categories.isError ? (
              <Button size="sm" onClick={() => void categories.refetch()}>
                Retry categories
              </Button>
            ) : (
              <NativeSelect
                size="sm"
                className="w-full"
                aria-label="Category"
                disabled={busy || categories.isPending}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <NativeSelectOption value="">Choose a category</NativeSelectOption>
                {options.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )
          ) : (
            <Input
              className="h-7"
              aria-label="Transaction note"
              disabled={busy}
              maxLength={1000}
              placeholder="Add a note · stays open"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          ))}
      </div>
    </SwipeDecisionCard>
  );
}
