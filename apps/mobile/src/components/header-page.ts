import { type Href, router, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useId, useRef, useSyncExternalStore } from "react";
import type { RowAction } from "./row-action-button";

/** A header's right side, drawn to suit what is behind it. */
export type HeaderTrailing = ReactNode | ((tone: { ink: string; fill: string }) => ReactNode);

/** What a page adds to the iPhone header above it while the page is on screen. */
export type HeaderPage = {
  /** Rows of the "…" menu, above the usual ones. */
  menu?: readonly RowAction[];
  /** Turns the header into a detail page's: Back, a centered title and "…". */
  detail?: {
    title: string;
    /** Goes back when left out. */
    onBack?: () => void;
    /** Takes the place of "…", such as the people a project is shared with. */
    trailing?: HeaderTrailing;
  };
};

let shown: { owner: string; page: HeaderPage } | null = null;
const listeners = new Set<() => void>();
const publish = (next: typeof shown) => {
  shown = next;
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const read = () => shown?.page;
export const useHeaderPage = () => useSyncExternalStore(subscribe, read, read);

/**
 * Tells the header above this page what the page adds to it. The header sits outside the page, so
 * it only listens while the page has the focus. Handlers may change on every render.
 */
export function useWorkspaceHeader(page: HeaderPage) {
  const owner = useId();
  const latest = useRef(page);
  latest.current = page;
  const focused = useRef(false);
  const show = useCallback(() => {
    const { menu, detail } = latest.current;
    publish({
      owner,
      page: {
        menu: menu?.map((action) => ({
          ...action,
          onPress: () => latest.current.menu?.find(({ id }) => id === action.id)?.onPress(),
        })),
        detail: detail && {
          ...detail,
          ...(detail.onBack && { onBack: () => latest.current.detail?.onBack?.() }),
        },
      },
    });
  }, [owner]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      show();
      return () => {
        focused.current = false;
        // The next page may already have said what it adds.
        if (shown?.owner === owner) publish(null);
      };
    }, [owner, show]),
  );
  // An open native menu closes when its rows change, so only a real change is told.
  const shape = JSON.stringify([
    page.menu?.map(({ onPress: _, ...action }) => action),
    page.detail && { title: page.detail.title, back: !!page.detail.onBack },
  ]);
  const { trailing } = page.detail ?? {};
  // biome-ignore lint/correctness/useExhaustiveDependencies: these say when to tell the header.
  useEffect(() => {
    if (focused.current) show();
  }, [shape, trailing, show]);
}

/** What the Go to and Search pages ask of the workspace under them once they have closed. */
export type HeaderRequest = { workspace: string } | { filter: string };
let request: HeaderRequest | null = null;
export const askHeader = (next: HeaderRequest) => {
  request = next;
};
export const takeHeaderRequest = () => {
  const next = request;
  request = null;
  return next;
};

export const workspaceHref = (id: string) => (id === "index" ? "/" : `/${id}`) as Href;

/**
 * Opens a workspace from Go to. The workspace under it makes the switch once Go to has closed, so
 * it slides as usual and nothing piles up behind it.
 */
export function openWorkspace(id: string) {
  if (!router.canDismiss()) return router.replace(workspaceHref(id));
  askHeader({ workspace: id });
  router.dismissAll();
}
