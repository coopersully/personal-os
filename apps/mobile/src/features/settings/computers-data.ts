import type { Computer, ComputerAction, ComputerOverview } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { usePageFocused } from "../../components/page-focus";
import { dayAndTime } from "../../components/when";
import { useWorkspaceAccess } from "../../navigation/access";
import { useShown, useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import type { DecisionSide } from "../decisions/decision-stack";
import { answerWords, localDay } from "./computers-look";
import { useSettingsAction } from "./data";

export const isOpen = ({ status }: Pick<ComputerAction, "status">) =>
  status === "waiting" || status === "running";
/** The action of one kind that is still going. */
export const openAction = (computer: Computer, kind: ComputerAction["kind"]) =>
  computer.actions.find((action) => action.kind === kind && isOpen(action));

/** Today in the person's time zone, for numbers the server counts by day. */
export const useComputerDay = () => localDay(new Date(), useAuth().state.user?.planningTimezone);

/** Every computer and the one question about them. Reads often only while something is going on. */
export function useComputers({ often = false }: { often?: boolean } = {}) {
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  const owner = state.user?.id;
  const epoch = session.epoch();
  const shown = useShownInterval(60_000);
  return useQuery({
    queryKey: ["settings", owner, epoch, "computers"],
    meta: { scopedReadFeedback: true },
    queryFn: () => {
      if (!owner || epoch !== session.epoch()) throw new Error("Your session changed.");
      return session.api().listComputers();
    },
    enabled: !!owner && access.full,
    retry: false,
    refetchInterval: ({ state: { data } }) =>
      shown &&
      (often || data?.computers.some((computer) => computer.actions.some(isOpen)) ? 4_000 : shown),
  });
}

export const useComputersAlert = (query: ReturnType<typeof useComputers>) =>
  useOldNumbersAlert(query, query.data?.asOf);

/**
 * Says on the page that a refresh failed while older numbers are still up. The likeliest reason is
 * that nohmi's own computer is off, and then nothing here is known to be true any more.
 */
export function useOldNumbersAlert(
  { isError, refetch }: Pick<ReturnType<typeof useQuery>, "isError" | "refetch">,
  asOf: string | undefined,
) {
  const stale = isError && !!asOf;
  const since = asOf && dayAndTime(asOf);
  const again = useRef(refetch);
  again.current = refetch;
  // The list stays under the computer opened from it, so each page has an alert of its own.
  const alertId = `numbers-read-${useId()}`;
  const inFocus = usePageFocused();
  const onScreen = useShown() && inFocus;
  useEffect(() => {
    if (!stale) dismissToast(alertId);
    else if (onScreen)
      actionToast("Couldn’t reach nohmi").problem({
        id: alertId,
        description: `These numbers are from ${since?.replace(/^T/, "t").replace(/^Y/, "y")}.`,
        action: { label: "Retry", onClick: () => void again.current() },
      });
  }, [alertId, onScreen, stale, since]);
  useEffect(() => () => void dismissToast(alertId), [alertId]);
}

/** Changes to computers. Each one shows the list the server returned at once. */
export function useComputerChange() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const action = useSettingsAction();
  const queryKey = ["settings", state.user?.id, session.epoch(), "computers"];
  const show = (overview: ComputerOverview) => client.setQueryData(queryKey, overview);
  return {
    ...action,
    show,
    /**
     * Shows one app's saved level. Two apps can save at once and answer in either order, so the
     * rest of the page stays as it is until it is read again.
     */
    showAccess: (overview: ComputerOverview, computerId: string, connectionId: string) => {
      const saved = overview.computers
        .find(({ id }) => id === computerId)
        ?.access.filter((entry) => entry.connectionId === connectionId);
      client.setQueryData<ComputerOverview>(queryKey, (current) =>
        current && saved
          ? {
              ...current,
              computers: current.computers.map((computer) =>
                computer.id === computerId
                  ? {
                      ...computer,
                      access: [
                        ...computer.access.filter((entry) => entry.connectionId !== connectionId),
                        ...saved,
                      ],
                    }
                  : computer,
              ),
            }
          : overview,
      );
      void client.invalidateQueries({ queryKey });
    },
    reread: () => client.invalidateQueries({ queryKey }),
  };
}

/** Answers the question about a computer, from Devices or from Today. */
export function useAnswerComputer() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const live = useRef({ owner: state.user?.id, epoch: session.epoch() });
  live.current = { owner: state.user?.id, epoch: session.epoch() };
  return async (question: NonNullable<ComputerOverview["question"]>, side: DecisionSide) => {
    const { owner, epoch } = live.current;
    const queryKey = ["settings", owner, epoch, "computers"];
    try {
      const overview = await session
        .api()
        .answerComputerQuestion({ id: question.id, answer: side });
      if (live.current.owner !== owner || session.epoch() !== epoch)
        return { outcome: "abandoned" as const };
      client.setQueryData(queryKey, overview);
      if (["room", "update", "copy"].includes(question.kind) && side === "yes")
        for (const root of ["tasks", "today"]) void client.invalidateQueries({ queryKey: [root] });
      return { outcome: "applied" as const, title: answerWords(question, side) };
    } catch (error) {
      void client.invalidateQueries({ queryKey });
      const status = (error as { status?: number }).status;
      return {
        outcome: status === 404 || status === 409 ? ("stale" as const) : ("unconfirmed" as const),
      };
    }
  };
}
