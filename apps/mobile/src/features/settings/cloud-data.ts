import type { CloudChange, CloudQuestion, CloudReach, CloudStorage } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useWorkspaceAccess } from "../../navigation/access";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import type { DecisionResult, DecisionSide } from "../decisions/decision-stack";
import { useOldNumbersAlert } from "./computers-data";
import { type SettingsApi, useSettingsAction } from "./data";
import { openOutside } from "./open-outside";

const moving = ({ status }: Pick<CloudChange, "status">) =>
  status === "waiting" || status === "undoing";

/** Every account and what it asks. Reads often only while something is on its way. */
export function useCloudStorage() {
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  const owner = state.user?.id;
  const epoch = session.epoch();
  const shown = useShownInterval(60_000);
  return useQuery({
    queryKey: ["settings", owner, epoch, "cloud-storage"],
    meta: { scopedReadFeedback: true },
    queryFn: () => {
      if (!owner || epoch !== session.epoch()) throw new Error("Your session changed.");
      return session.api().getCloudStorage();
    },
    enabled: !!owner && access.full,
    retry: false,
    refetchInterval: ({ state: { data } }) =>
      shown &&
      (data?.changes.some(moving) ||
      data?.accounts.some(({ provider, status }) => status === "waiting" && provider !== "icloud")
        ? 4_000
        : shown),
  });
}

/** Says on the page that these are older numbers, once nohmi can't be reached. */
export const useCloudAlert = ({
  data,
  dataUpdatedAt,
  isError,
  refetch,
}: ReturnType<typeof useCloudStorage>) =>
  useOldNumbersAlert({ isError, refetch }, data && new Date(dataUpdatedAt).toISOString());

/** How long most providers take to answer, so a pull ends with their new numbers. */
const answerMs = 2_000;
/** Pull to refresh: asks every provider again, then shows what they said. */
export function useCloudRefresh() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  return async () => {
    const queryKey = ["settings", state.user?.id, session.epoch()];
    await session.api().refreshCloudStorage();
    await new Promise((done) => setTimeout(done, answerMs));
    await client.refetchQueries({ queryKey, type: "active" }, { throwOnError: true });
  };
}

/** Changes to accounts. Each one shows what the server returned at once. */
export function useCloudChange() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const action = useSettingsAction();
  const queryKey = ["settings", state.user?.id, session.epoch(), "cloud-storage"];
  return {
    ...action,
    /** Runs one change and shows the accounts it left. */
    save: (change: (api: SettingsApi) => Promise<CloudStorage>, success?: string) =>
      action.run(async (api) => {
        client.setQueryData(queryKey, await change(api));
      }, success),
    /** Opens the provider's own sign-in page. */
    signIn: (input: { provider: "google" | "dropbox"; reach: CloudReach; address?: string }) =>
      action.run(async (api) => openOutside(await api.connectCloud(input))),
    undo: (id: string) =>
      action.run(async (api) => {
        await api.undoCloudChange(id);
        await client.invalidateQueries({ queryKey });
      }),
  };
}

/** What an answer did, for the one line that follows it. */
function answered({ kind }: CloudQuestion, side: DecisionSide) {
  if (kind === "clean_up") return side === "yes" ? "Going to the trash" : "Kept";
  return side === "yes"
    ? "Opened. Finish there"
    : kind === "stop_paying"
      ? "Keeping it"
      : "Left it";
}

/** Answers a question about storage, from its page or from Today. */
export function useAnswerCloud() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const live = useRef({ owner: state.user?.id, epoch: session.epoch() });
  live.current = { owner: state.user?.id, epoch: session.epoch() };
  return async (question: CloudQuestion, side: DecisionSide): Promise<DecisionResult> => {
    const { owner, epoch } = live.current;
    const queryKey = ["settings", owner, epoch, "cloud-storage"];
    const current = () => live.current.owner === owner && session.epoch() === epoch;
    const { accountId, batchId, kind, url } = question;
    const api = session.api();
    try {
      if (kind === "clean_up") {
        if (!batchId) return { outcome: "stale" };
        const data = await api.answerCloudChange(batchId, side === "yes");
        if (!current()) return { outcome: "abandoned" };
        client.setQueryData(queryKey, data);
        return { outcome: "applied", title: answered(question, side) };
      }
      // The person finishes at the provider, so its page opens before anything is saved.
      if (side === "yes" && url) await openOutside(url);
      const data = await api.answerCloudQuestion(accountId, { kind, yes: side === "yes" });
      if (!current()) return { outcome: "abandoned" };
      client.setQueryData(queryKey, data);
      return {
        outcome: "applied",
        title: answered(question, side),
        undo: async () => {
          if (!current()) return "refused";
          const back = await api.takeBackCloudAnswer(accountId, kind);
          if (current()) client.setQueryData(queryKey, back);
          return "undone";
        },
      };
    } catch (error) {
      void client.invalidateQueries({ queryKey });
      const status = (error as { status?: number }).status;
      return { outcome: status === 404 || status === 409 ? "stale" : "unconfirmed" };
    }
  };
}
