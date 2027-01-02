import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getItemAsync, setItemAsync } from "../../components/device-storage";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { readChannel } from "./channel";

/**
 * Whether a workspace's Chat is in its bar, from the first frame it can: as it was last time, until
 * nohmi has answered. Otherwise a page that arrives late moves the ones beside it.
 */
export function useRememberedChat(
  workspace: "mail" | "tasks" | "calendar",
  owner: string | undefined,
  known: boolean,
  now: boolean,
) {
  const key = owner && `personal-os.${workspace}.bar-pages.v1.${owner}`;
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    let current = true;
    void getItemAsync(key)
      .catch(() => null)
      .then((saved) => {
        if (current) setLast(saved);
      });
    return () => {
      current = false;
    };
  }, [key]);
  useEffect(() => {
    // A device that can't save it only shows the page later next time.
    if (key && known) void Promise.resolve(setItemAsync(key, String(Number(now)))).catch(() => {});
  }, [key, known, now]);
  // An older version wrote a second digit, for a page that is now always there.
  return now || (!known && last?.[0] === "1");
}

/** Whether Tasks' or Calendar's Chat is in the bar. It needs an agent, so it arrives with one. */
export function useChatInBar(workspace: "tasks" | "calendar", asked = true) {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const opens = useWorkspaceAccess().opens(`/${workspace}/chat`);
  const answers = useQuery({
    queryKey: ["chat-agent", owner, workspace],
    queryFn: async () =>
      (await readChannel(session.api(), workspace, "UTC", undefined)).upkeepConnected === true,
    enabled: !!owner && opens && asked,
    staleTime: 60_000,
    // It only leaves the page out of the bar. Opening the chat says what failed.
    meta: { scopedReadFeedback: true },
  });
  return useRememberedChat(workspace, owner, answers.isSuccess, answers.data === true);
}
