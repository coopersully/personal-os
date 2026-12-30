import { useQueryClient } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useWorkspaceAccess } from "../navigation/access";
import { readOwner } from "../navigation/on-screen";
import { type WorkspaceName, workspaceOrder } from "../navigation/workspace-order";
import { motion } from "../theme";

/** How long the page has to be quiet before the next workspace loads, and between two looks. */
const quiet = 600;

/**
 * Loads the other workspaces before they are opened, one at a time and only while nothing else is
 * loading, so most switches have nothing to wait for. Only those the account may open.
 */
export function usePreloadedWorkspaces(active: WorkspaceName) {
  const client = useQueryClient();
  const access = useWorkspaceAccess();
  const latest = useRef({ active, access });
  latest.current = { active, access };
  useEffect(() => {
    const left = new Set<WorkspaceName>(workspaceOrder);
    let settled = false;
    const timer = setInterval(() => {
      left.delete(latest.current.active);
      const idle = AppState.currentState === "active" && client.isFetching() === 0;
      // Two quiet looks in a row, so the pause between two reads of one page doesn't count.
      if (!idle || !settled) {
        settled = idle;
        return;
      }
      settled = false;
      const next = [...left].find((id) =>
        latest.current.access.opens(id === "index" ? "/today" : `/${id}`),
      );
      if (!next) return clearInterval(timer);
      left.delete(next);
      router.prefetch((next === "index" ? "/" : `/${next}`) as Href);
    }, quiet);
    return () => clearInterval(timer);
  }, [client]);
}

/**
 * Rereads what has gone stale when a workspace is opened again. Its pages stayed in place, so
 * nothing mounts to ask for it. What is on screen stays until the new answer is there.
 */
export function useFreshWorkspace(active: WorkspaceName) {
  const client = useQueryClient();
  const last = useRef(active);
  useEffect(() => {
    if (last.current === active) return;
    last.current = active;
    // Today reads from every workspace. The others don't need each other's records.
    const others: unknown[] =
      active === "index" ? [] : ["today", ...workspaceOrder.filter((id) => id !== active)];
    // After the fade, so an answer that comes at once doesn't land in the middle of it.
    const timer = setTimeout(() => {
      // A page can already be refreshing on focus. Let that read finish through the fade.
      void client.refetchQueries(
        {
          type: "active",
          stale: true,
          predicate: ({ queryKey }) => !others.includes(readOwner(queryKey)),
        },
        { cancelRefetch: false },
      );
    }, motion.fade);
    return () => clearTimeout(timer);
  }, [active, client]);
}
