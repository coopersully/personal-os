import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useAuth } from "../features/auth/context";
import { useWorkspaceHeader } from "./header-page";
import { summaryHeader, usePageSummary } from "./page-summary";
import type { RowAction } from "./row-action-button";

/** A summary's words as one line on the sky, for a page with nothing to lay them over. */
export const onSky = (title: string, line?: string) =>
  [/[.!?…]$/.test(title) ? title : `${title}.`, line].filter(Boolean).join(" ");

export type SummaryWords = {
  /** Which summary this is. It opens by itself again only when this changes. */
  id: string;
  title: string;
  line?: string | undefined;
  /** When what it rests on was read. */
  time?: string | undefined;
  action?: { label: string; onPress: () => void } | undefined;
  /** Also called when it is dismissed, for a summary that several pages say once. */
  onDismiss?: (() => void) | undefined;
};

export type PictureSummary = {
  workspace: string;
  /** Null when the page has to say it on the sky: nothing to cover, or a problem to show. */
  words: SummaryWords | null;
  open: boolean;
  dismiss: () => void;
  /** Whether the page is scrolled to its top; `PictureScreen` keeps it. */
  atTop: RefObject<boolean>;
  /** A lasting problem on the page is more important than its summary. */
  setBlocked: (blocked: boolean) => void;
};

/**
 * The summary over a page that opens on a drawing, and the page's header rows with it. Pass the
 * result to `PictureScreen`. `words` is null while there is nothing to say over the page.
 */
export function usePictureSummary({
  workspace,
  words,
  menu,
}: {
  workspace: string;
  words: SummaryWords | null;
  menu: readonly RowAction[];
}): PictureSummary {
  const owner = useAuth().state.user?.id;
  const atTop = useRef(true);
  const [blocked, setBlocked] = useState(false);
  const page = usePageSummary({
    page: workspace,
    owner,
    id: words?.id,
    ready: !blocked,
    atTop: () => atTop.current,
  });
  const summary = {
    ...page,
    dismiss: () => {
      page.dismiss();
      words?.onDismiss?.();
    },
  };
  // While the page has something else to show it can be scrolled, and a page being read isn't covered
  // again when that is over. "Show summary" still opens it.
  const quiet = blocked || !words;
  const [away, setAway] = useState(false);
  useLayoutEffect(() => setAway(quiet || !atTop.current), [quiet]);
  const open = summary.open && !quiet && !away;
  const show = () => {
    setAway(false);
    summary.show();
  };
  useWorkspaceHeader(
    words ? summaryHeader({ ...summary, open, show }, { menu, disabled: blocked }) : { menu },
  );
  return {
    workspace,
    words: blocked ? null : words,
    open,
    dismiss: summary.dismiss,
    atTop,
    setBlocked,
  };
}
