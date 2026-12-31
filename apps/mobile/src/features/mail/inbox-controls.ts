import type { MailFiling, MailListRules } from "@personal-os/domain";
import { createContext, type ReactNode } from "react";
import type { MailScope } from "./logic";

/** Main is the inbox without what the plain rules set aside; Updates is what they set aside. */
export const MAIN_VIEW = "main";
export const UPDATES_VIEW = "updates";
export const updatesView = (filing: MailFiling) => `${UPDATES_VIEW}:${filing}`;

/** The built-in views, in the order they come before the person's own lists. */
export const mailViews = [
  { id: "all", title: "All" },
  { id: "unread", title: "Unread" },
  { id: "starred", title: "Starred" },
  { id: MAIN_VIEW, title: "Main" },
  { id: UPDATES_VIEW, title: "Updates" },
  { id: "snoozed", title: "Snoozed" },
  { id: "sent", title: "Sent" },
  { id: "drafts", title: "Drafts" },
  { id: "scheduled", title: "Scheduled" },
  { id: "archive", title: "Archive" },
  { id: "spam", title: "Spam" },
  { id: "trash", title: "Trash" },
] as const;
export type MailView = { id: string; title: string };

/** Which mail an inbox view asks for. A list of the person's own has no rules. */
export const viewRules = (chosen: string): MailListRules | undefined =>
  chosen === "all"
    ? "all"
    : chosen === MAIN_VIEW
      ? "sorted"
      : chosen.split(":")[0] === UPDATES_VIEW
        ? "filed"
        : undefined;

/** What the row of filters above the mail shows and has chosen. Mail always covers every inbox. */
export const InboxControls = createContext<{
  views: readonly MailView[];
  /** A view's id, one kind of update, or the id of one of the person's lists. */
  chosen: string;
  choose: (id: string) => void;
  compose?: ReactNode;
  swipe?: { left: string; right: string };
  photos?: ReadonlyMap<string, string>;
  scope?: MailScope;
} | null>(null);
