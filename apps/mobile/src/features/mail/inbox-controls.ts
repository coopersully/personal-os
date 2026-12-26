import { createContext, type ReactNode } from "react";
import type { MailScope } from "./logic";
export const conversationFolders = {
  inbox: "All conversations",
  snoozed: "Snoozed",
  starred: "Starred",
  sent: "Sent",
  scheduled: "Scheduled",
  drafts: "Drafts",
  spam: "Spam",
  trash: "Trash",
  archive: "Archive",
} as const;
export type ConversationFolder = keyof typeof conversationFolders;
export const InboxControls = createContext<{
  accountIds: string[] | undefined;
  unavailable?: boolean;
  title: string;
  heading: ReactNode;
  compose?: ReactNode;
  swipe?: { left: string; right: string };
  photos?: ReadonlyMap<string, string>;
  scope?: MailScope;
  /** Shows all conversations across every inbox. */
  whole?: () => void;
} | null>(null);
