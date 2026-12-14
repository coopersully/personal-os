import {
  type RitualActionInput,
  type RitualResponseInput,
  type RitualState,
  ritualOwnerLabel,
  ritualPhase,
  ritualShouldPresent,
} from "@personal-os/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "../../api.js";
import { FireIcon } from "../../components/icons.js";
import { Button } from "../../components/ui/button.js";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../../components/ui/card.js";
import { Progress } from "../../components/ui/progress.js";
import { classifyMutationError } from "../../lib/feedback.js";
import { ritualDeviceId } from "../desktop/ritual-bridge.js";
import { announceRitualSkip, RitualChecklist, ritualSkippingMessage } from "./ritual-overlay.js";
import { ritualStepProgress } from "./ritual-ready-card.js";

type Snapshot = { state: RitualState; receivedAt: number };
const currentKey = (userId: string) => ["ritual-current", userId];

/**
 * A due ritual as a card at the top of Today. Nothing floats on the web: the card sits in the page,
 * opens its steps in place, and skips with one tap. Today renders it; the card owns its own data.
 */
export function DueRitualCard({
  userId,
  onSettled,
  externalHeading = false,
}: {
  userId: string;
  externalHeading?: boolean;
  /**
   * Called after this card's own skip or completion removes it while it held focus, so Today can
   * move focus to a stable target instead of leaving it on the document body.
   */
  onSettled?: (() => void) | undefined;
}) {
  const cache = useQueryClient();
  const owner = useRef(userId);
  owner.current = userId;
  const active = useRef(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  // Whether focus was last inside the card. A control disabled while saving drops focus to the
  // body without moving it anywhere else, which still counts as the card's focus.
  const focusWithin = useRef(false);
  const pendingSettle = useRef(false);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const [expanded, setExpanded] = useState<string | null>(null);
  const errorToast = useId();
  const skipToast = useId();
  const details = useId();
  const lastError = useRef<string | null>(null);
  const [, tick] = useState(0);
  const query = useQuery({
    queryKey: currentKey(userId),
    queryFn: async (): Promise<Snapshot> => ({
      state: await api.getCurrentRitual(),
      receivedAt: performance.now(),
    }),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: 10_000,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      toast.dismiss(errorToast);
    };
  }, [errorToast]);
  useEffect(() => {
    if (query.error) {
      const message = classifyMutationError(query.error, {
        action: "refresh your ritual",
        safeToRetry: true,
      }).message;
      if (lastError.current !== message) {
        lastError.current = message;
        toast.error(message, {
          id: errorToast,
          action: {
            label: "Retry",
            onClick: () => {
              if (active.current && owner.current === userId) void query.refetch();
            },
          },
        });
      }
    } else lastError.current = null;
  }, [query.error, query.refetch, errorToast, userId]);
  useEffect(() => {
    const refresh = () => {
      void query.refetch();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [query.refetch]);
  useEffect(() => {
    if (query.data?.state.current?.status !== "pending") return;
    const timer = setInterval(() => tick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [query.data?.state.current?.status]);

  async function accept(state: RitualState, user: string, completed = false) {
    await cache.cancelQueries({ queryKey: currentKey(user), exact: true });
    if (active.current && owner.current === user) {
      const focused = document.activeElement;
      const hadFocus =
        !!section.current?.contains(focused) ||
        (focusWithin.current && (!focused || focused === document.body));
      // The card leaves on the next render; the layout effect below moves focus once it has.
      if (hadFocus && state.current?.status !== "pending") pendingSettle.current = true;
      cache.setQueryData<Snapshot>(currentKey(user), { state, receivedAt: performance.now() });
      void cache.invalidateQueries({ queryKey: ["ritual-history"] });
      if (completed) {
        void cache.invalidateQueries({ queryKey: ["reminders"] });
        void cache.invalidateQueries({ queryKey: ["tasks"] });
      }
    }
  }
  const response = useMutation({
    mutationFn: ({
      id,
      stepId,
      input,
    }: {
      id: string;
      stepId: string;
      input: RitualResponseInput;
      user: string;
    }) => api.saveRitualResponse(id, stepId, input),
    onMutate: ({ user }) => cache.cancelQueries({ queryKey: currentKey(user), exact: true }),
    // The last submitted answer can finish the ritual on the server, like Done.
    onSuccess: (state, { user }) => accept(state, user, state.current?.status === "completed"),
  });
  const action = useMutation({
    mutationFn: ({ id, input }: { id: string; input: RitualActionInput; user: string }) =>
      api.recordRitualAction(id, input),
    onMutate: ({ user }) => cache.cancelQueries({ queryKey: currentKey(user), exact: true }),
    onSuccess: (result, { user, input }) =>
      accept(result.state, user, result.outcome === "applied" && input.kind === "complete"),
  });

  const snapshot = query.data;
  const current = snapshot?.state.current;
  // Use server time plus monotonic elapsed time, independent of the device's wall clock.
  const now = snapshot
    ? Date.parse(snapshot.state.serverNow) + Math.max(0, performance.now() - snapshot.receivedAt)
    : NaN;
  const presenting =
    !!snapshot &&
    !!current &&
    Number.isFinite(now) &&
    ritualShouldPresent(current, new Date(now).toISOString());
  useLayoutEffect(() => {
    if (presenting || !pendingSettle.current) return;
    pendingSettle.current = false;
    focusWithin.current = false;
    settled.current?.();
  }, [presenting]);
  if (!presenting) return null;
  const occurrence = current;
  const open = expanded === occurrence.id;
  const phase = ritualPhase(occurrence.definition);
  const { done, total } = ritualStepProgress(occurrence);
  const streak = snapshot.state.streakCount;

  // Skip is one tap; Sonner offers a ten-second Undo that reopens it.
  async function skip() {
    toast.loading(ritualSkippingMessage, { id: skipToast });
    try {
      const result = await action.mutateAsync({
        id: occurrence.id,
        user: userId,
        input: {
          kind: "skip",
          requestId: crypto.randomUUID(),
          deviceId: ritualDeviceId(),
          expectedRevision: occurrence.revision,
          observedAt: new Date().toISOString(),
        },
      });
      if (result.outcome === "conflict")
        toast.error("This ritual changed. Please try again.", { id: skipToast });
      else
        announceRitualSkip({
          toastId: skipToast,
          state: result.state,
          record: (id, input) => action.mutateAsync({ id, input, user: userId }),
          onReopened: () => undefined,
        });
    } catch (error) {
      toast.error(
        classifyMutationError(error, { action: "skip this ritual", safeToRetry: false }).message,
        { id: skipToast },
      );
    }
  }

  return (
    <section
      ref={section}
      onFocus={() => {
        focusWithin.current = true;
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next as Node)) focusWithin.current = false;
      }}
      aria-label={occurrence.definition.title}
      className="due-ritual-card"
      data-ritual-kind={phase}
    >
      {open ? (
        <RitualChecklist
          key={occurrence.id}
          panel
          state={snapshot.state}
          minimizeLabel="Close"
          onMinimize={() => {
            setExpanded(null);
            requestAnimationFrame(() => openButton.current?.focus({ preventScroll: true }));
          }}
          saveResponse={(stepId, input) =>
            response.mutateAsync({ id: occurrence.id, stepId, input, user: userId })
          }
          act={(input) => action.mutateAsync({ id: occurrence.id, input, user: userId })}
          loadSource={(reads) =>
            reads === "finance" ? api.getFinanceGlance() : api.getTodayGlance()
          }
        />
      ) : (
        <>
          {externalHeading && (
            <header className="board-card-header">
              <h2>{occurrence.definition.title}</h2>
            </header>
          )}
          <Card size="sm">
            <CardHeader>
              <p className="due-ritual-card__owner text-xs text-muted-foreground">
                Ritual · {ritualOwnerLabel(occurrence.definition.owner)}
              </p>
              {!externalHeading && (
                <CardTitle>
                  <h2>{occurrence.definition.title}</h2>
                </CardTitle>
              )}
              <CardDescription id={details}>
                {done
                  ? `${done} of ${total} steps done`
                  : `${total} ${total === 1 ? "step" : "steps"} · about two minutes`}
                {streak ? (
                  <span className="due-ritual-card__streak">
                    {" · "}
                    <FireIcon aria-hidden="true" className="size-3.5" />
                    <span aria-hidden="true">{streak}</span>
                    <span className="sr-only">{`${streak}-day streak`}</span>
                  </span>
                ) : null}
              </CardDescription>
              <CardAction className="flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={action.isPending}
                  onClick={() => void skip()}
                >
                  Skip
                </Button>
                <Button
                  ref={openButton}
                  size="sm"
                  aria-label={`Start ${occurrence.definition.title}`}
                  aria-describedby={details}
                  onClick={() => setExpanded(occurrence.id)}
                >
                  {done ? "Continue" : "Start"}
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <Progress value={total ? (done / total) * 100 : 0} aria-hidden="true" />
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
