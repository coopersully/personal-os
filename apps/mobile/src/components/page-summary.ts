import { useEffect, useState } from "react";
import { useShown } from "../navigation/shown";
import { getItemAsync, setItemAsync } from "./device-storage";
import type { HeaderPage } from "./header-page";
import type { RowAction } from "./row-action-button";

export type PageSummary = { open: boolean; show: () => void; dismiss: () => void };

/**
 * Whether a page's summary lies over it. A new summary opens by itself once, never over a page the
 * person has started to scroll. Dismissing it is remembered on this device by page, account and
 * summary; its words are not stored.
 */
export function usePageSummary({
  page,
  owner,
  id,
  ready = true,
  atTop = () => true,
}: {
  /** A short fixed name, such as "mail" or "tasks". */
  page: string;
  /** The account signed in. */
  owner: string | undefined;
  /** Which summary there is, such as when it was written. Undefined when there is none. */
  id: string | undefined;
  /** The page has loaded and nothing else is going on in it. */
  ready?: boolean;
  atTop?: () => boolean;
}): PageSummary {
  const shown = useShown();
  const [open, setOpen] = useState(false);
  const key = owner && `personal-os.${page}.summary-dismissed.v1.${owner}`;
  /** The last summary dismissed, once the device has said. */
  const [dismissed, setDismissed] = useState<{ key: string; id: string | null }>();
  useEffect(() => {
    setOpen(false);
    setDismissed(undefined);
    if (!key) return;
    let current = true;
    void getItemAsync(key)
      .catch(() => null)
      .then((saved) => {
        // Someone can show and dismiss it before the device answers.
        if (current) setDismissed((now) => (now?.key === key ? now : { key, id: saved }));
      });
    return () => {
      current = false;
    };
  }, [key]);
  const isNew = !!id && !!dismissed && dismissed.key === key && dismissed.id !== id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolling back up opens nothing.
  useEffect(() => {
    if (shown && ready && isNew && atTop()) setOpen(true);
  }, [shown, ready, isNew, id]);
  return {
    open,
    show: () => setOpen(true),
    dismiss: () => {
      setOpen(false);
      if (!key || !id) return;
      setDismissed({ key, id });
      // A device that can't save it shows the same summary again at the next launch.
      void Promise.resolve(setItemAsync(key, id)).catch(() => {});
    },
  };
}

/** The first row of a page's "…" menu. */
export const showSummary = (summary: Pick<PageSummary, "show">, disabled = false): RowAction => ({
  id: "summary",
  label: "Show summary",
  icon: "summary",
  disabled,
  onPress: summary.show,
});

/** The header's X while the summary is open. */
export const closeSummary = (summary: Pick<PageSummary, "dismiss">) => ({
  label: "Dismiss summary",
  onPress: summary.dismiss,
});

/**
 * What a page with a summary passes to `useWorkspaceHeader`: an X while the summary is open, in the
 * place of the "…" whose first row brings it back.
 */
export const summaryHeader = (
  summary: PageSummary,
  { menu = [], disabled = false }: { menu?: readonly RowAction[]; disabled?: boolean } = {},
): HeaderPage => ({
  menu: [showSummary(summary, disabled), ...menu],
  ...(summary.open && { close: closeSummary(summary) }),
});
