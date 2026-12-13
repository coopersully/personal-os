import { applyScheduleDecision } from "@personal-os/api-client/decisions";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { useState } from "react";
import { api } from "@/api";
import { InfoIcon } from "@/components/icons";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { FinanceDecisionCard } from "./finance-decision-card";
import { AttentionActions, ReviewActions } from "./review-actions";
import { CompactSwipeDecisionCard, SwipeDecisionCard } from "./swipe-decision-card";

export type ScheduleChoice = {
  id: string;
  recordId: string;
  domain: "calendar" | "tasks";
  title: string;
  summary: string;
  kind: "decision";
};
export function ChatDecisionCard({
  item,
  userId,
  disabled,
  onChanged,
  later,
  waiting,
}: {
  item: AgentAccessWorkItem | ScheduleChoice;
  userId: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
  later: () => void;
  waiting: boolean;
}) {
  const [open, setOpen] = useState(false);
  const schedule = item.kind === "decision" ? item : null;
  const answer = useFeedbackMutation({
    feedback: { action: "save this schedule decision", safeToRetry: false, form: false },
    mutationFn: async (side: "accept" | "decline") => {
      if (!schedule) throw Error("Missing proposal");
      const result = await applyScheduleDecision(
        api,
        { workspace: schedule.domain, id: schedule.recordId },
        side,
      );
      if (result !== "applied") throw Error("Couldn’t confirm this schedule decision.");
    },
    onSettled: onChanged,
  });
  const domain = item.domain;
  if (!domain) return null;
  const details = () => setOpen(true);
  const preview = item.kind === "decision" ? undefined : item.preview;
  const summary = item.summary.trim() || preview?.map((field) => field.value).join(" · ") || "";
  const props = { domain, title: item.title, summary, disabled };
  const defer = { label: "Later", run: later, disabled: waiting };
  const finance = item.kind !== "decision" && item.id.startsWith("finance-review:");
  const simple = item.kind !== "decision" && item.id.startsWith("attention:");
  const choices = {
    primary: { label: "Yes", run: () => answer.mutate("accept") },
    secondary: { label: "No", run: () => answer.mutate("decline") },
  };
  return (
    <>
      <div className="chat-choice">
        {schedule ? (
          <CompactSwipeDecisionCard {...props} {...choices} details={details} defer={defer} />
        ) : finance ? (
          <FinanceDecisionCard
            item={item}
            userId={userId}
            disabled={disabled}
            onChanged={onChanged}
            compact={{ defer, details }}
          />
        ) : simple ? (
          <AttentionActions
            item={item}
            onChanged={onChanged}
            renderChoices={(resolve, dismiss, blocked) => (
              <CompactSwipeDecisionCard
                details={details}
                defer={defer}
                {...props}
                disabled={disabled || blocked}
                primary={{ label: "Resolved", run: resolve }}
                secondary={{ label: "Dismiss", run: dismiss }}
              />
            )}
          />
        ) : (
          <SwipeDecisionCard
            {...props}
            primary={{ label: "Review", run: details }}
            secondary={defer}
          />
        )}
        {(simple || finance || schedule) && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="chat-choice-info"
            aria-label="Decision details"
            disabled={disabled}
            onClick={details}
          >
            <InfoIcon aria-hidden />
          </Button>
        )}
      </div>
      <ResponsiveDialog
        open={open}
        dismissible={!disabled}
        onOpenChange={(value) => {
          if (!disabled) setOpen(value);
        }}
      >
        <ResponsiveDialogContent
          className="flex min-h-0 flex-col overflow-hidden sm:max-w-xl"
          showCloseButton={!disabled}
        >
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {item.title.length > 36 ? "Decision details" : item.title}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="sr-only">
              Decision details
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {item.title.length > 36 && <p className="break-words font-semibold">{item.title}</p>}
            <p className="break-words">{summary}</p>
            {preview?.map((field) => (
              <p key={field.label} className="text-sm break-words">
                <strong>{field.label}</strong> {field.value}
              </p>
            ))}
            {item.kind === "decision" ? (
              <div className="grid grid-cols-2 gap-2">
                {[choices.secondary, choices.primary].map((choice) => (
                  <Button
                    key={choice.label}
                    disabled={disabled}
                    variant={choice === choices.primary ? "default" : "outline"}
                    onClick={choice.run}
                  >
                    {choice.label}
                  </Button>
                ))}
              </div>
            ) : (
              open && (
                <ReviewActions
                  item={item}
                  onChanged={async () => {
                    await onChanged();
                    setOpen(false);
                  }}
                />
              )
            )}
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
