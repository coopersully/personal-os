import { useQueryClient } from "@tanstack/react-query";
import { type Href, router } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useWorkspaceAccess } from "../navigation/access";
import { readOwner } from "../navigation/on-screen";
import { workspaceApp } from "../navigation/workspace-app";
import { type WorkspaceName, workspaceOrder } from "../navigation/workspace-order";
import {
  type WorkspacePageDefinition,
  type WorkspaceWithPages,
  workspacePages,
} from "../navigation/workspace-pages";
import { motion } from "../theme";

/** The pages always in a workspace's bar, besides the one it opens on. */
const pagesOf = (workspace: WorkspaceName) => {
  const pages: readonly WorkspacePageDefinition[] =
    workspace in workspacePages ? workspacePages[workspace as WorkspaceWithPages] : [];
  return pages
    .filter(({ name, apart, sometimes }) => name !== "index" && !apart && !sometimes)
    .map(({ name }) => `/${workspace}/${name}`);
};

/** How long the page has to be quiet before the next page loads, and between two looks. */
const quiet = 600;

/**
 * Loads the other pages in the open workspace's bar and then the other workspaces before they are
 * opened, one at a time and only while nothing else is loading, so most switches have nothing to wait
 * for. Only those the account may open. An app that is one workspace has no others.
 */
export function usePreloadedWorkspaces(active: WorkspaceName) {
  const client = useQueryClient();
  const access = useWorkspaceAccess();
  const latest = useRef(access);
  latest.current = access;
  const loaded = useRef(new Set<string>());
  useEffect(() => {
    loaded.current.add(`/${active}`);
    const wanted = [
      ...pagesOf(active),
      ...(workspaceApp ? [] : workspaceOrder.map((name) => `/${name}`)),
    ];
    let settled = false;
    const timer = setInterval(() => {
      const idle = AppState.currentState === "active" && client.isFetching() === 0;
      // Two quiet looks in a row, so the pause between two reads of one page doesn't count.
      if (!idle || !settled) {
        settled = idle;
        return;
      }
      settled = false;
      const next = wanted.find(
        (path) =>
          !loaded.current.has(path) && latest.current.opens(path === "/index" ? "/today" : path),
      );
      if (!next) return clearInterval(timer);
      loaded.current.add(next);
      router.prefetch((next === "/index" ? "/" : next) as Href);
    }, quiet);
    return () => clearInterval(timer);
  }, [active, client]);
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
      void client.refetchQueries({
        type: "active",
        stale: true,
        predicate: ({ queryKey }) => !others.includes(readOwner(queryKey)),
      });
    }, motion.fade);
    return () => clearTimeout(timer);
  }, [active, client]);
}
