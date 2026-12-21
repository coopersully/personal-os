import { useUnstableGlobalHref } from "expo-router";
import { useEffect, useRef } from "react";
import { shellNavigate } from "../shell/navigate";
import { browserMailSearchScope, mailLocationWith, readMailLocation } from "./browser-state";
import { leaveConversation } from "./composer-guard";

/** The header sits above the renderer router. Follow the same Expo location as ShellRenderer. */
export function useBrowserMailSearch() {
  const href = useUnstableGlobalHref();
  const active = useRef<string | null>(href);
  useEffect(() => {
    active.current = href;
    return () => {
      active.current = null;
    };
  }, [href]);
  const location = new URL(href || "/", "https://nohmi.invalid");
  if (location.pathname !== "/mail") return null;
  const destination = readMailLocation(location.search)?.destination;
  if (!destination) return null;
  return {
    route: destination.q ?? "",
    scope: browserMailSearchScope(destination),
    change: (save: () => string | undefined) => {
      const move = () => {
        // A reply guard can outlive the conversation that requested the move.
        if (active.current !== href) return;
        const q = save();
        if (q === undefined) return;
        shellNavigate(mailLocationWith(destination, { q, thread: null }), {
          replace: true,
        });
      };
      if (destination.thread) leaveConversation(move);
      else move();
    },
  };
}
