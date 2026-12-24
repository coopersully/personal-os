import { parseDestination } from "@personal-os/client-features/navigation";
import {
  idSchema,
  type SearchableWorkspace,
  type WorkspaceSearchResult,
} from "@personal-os/domain";
import type { Href } from "expo-router";
import type { IconName } from "../../components/icons";
import { nativeDestination } from "../../navigation/destinations";
import { workspaceSettingsPath } from "../settings/navigation";

const icons: Record<string, IconName> = {
  Event: "calendar",
  Calendar: "calendar",
  Task: "tasks",
  Reminder: "clock",
  List: "views",
  Project: "project",
  Conversation: "mail",
  Mailbox: "inbox",
  Rule: "settings",
  Transaction: "receipt",
  Account: "wallet",
  Category: "categoryTags",
  Plan: "target",
};
export function searchResultIcon(workspace: SearchableWorkspace, kind: string): IconName {
  return icons[kind] ?? workspace;
}

/** Server previews join optional parts with " · "; drop the parts a record does not have. */
export function searchResultPreview(preview: string) {
  return preview
    .split(" · ")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" · ");
}

const day = (date: string) =>
  new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    ...(date.startsWith(String(new Date().getFullYear())) ? {} : { year: "numeric" }),
    timeZone: "UTC",
  }).format(Date.parse(date));

/**
 * One result as a row says it: what kind of thing it is, unless the workspace's own icon already
 * says so, then where and when. A payment's amount goes on the right.
 */
export function searchResultLine({ kind, preview, state }: WorkspaceSearchResult) {
  const parts = searchResultPreview(preview).split(" · ");
  if (parts[0] === kind) parts.shift();
  const [, currency, amount] = /^([A-Z]{3}) (-?\d+\.\d\d)$/.exec(parts[0] ?? "") ?? [];
  if (currency) parts.shift();
  const value = Number(amount);
  return {
    detail: [state, ...parts.map((part) => (/^\d{4}-\d\d-\d\d$/.test(part) ? day(part) : part))]
      .filter(Boolean)
      .join(" · "),
    ...(currency && {
      amount: `${value < 0 ? "−" : ""}${new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
      }).format(Math.abs(value))}`,
    }),
  };
}

/** How well a title answers the words: the whole title, its start, the start of a word, or not. */
export function searchTitleRank(title: string, words: string) {
  const name = title.trim().toLowerCase();
  const term = words.trim().toLowerCase();
  if (name === term) return 3;
  if (name.startsWith(term)) return 2;
  return ` ${name}`.includes(` ${term}`) ? 1 : 0;
}

export type SearchDestination =
  | {
      kind: "screen";
      href: Href;
      /** Tab pages are switched to; details and settings open above the tabs. */
      open: "push" | "navigate";
    }
  /** Mail has no conversation route; the shared link opener reads it and shows the reader. */
  | { kind: "conversation"; id: string };
const detail = (href: Href): SearchDestination => ({ kind: "screen", href, open: "push" });
const page = (href: Href): SearchDestination => ({ kind: "screen", href, open: "navigate" });

/**
 * Where a search result opens. The server link is read through the shared navigation contract
 * first, so search opens a record exactly as a pasted or notified link to it would. A link the
 * contract has no native screen for, or a Settings page link, falls back to the nearest screen for
 * the result's kind.
 * Search never mutates and never invents a screen.
 */
export function searchDestination(
  workspace: SearchableWorkspace,
  result: WorkspaceSearchResult,
): SearchDestination {
  const parsed = parseDestination(result.href);
  // A Settings link names the page that holds a record (a calendar's page, say), not the record,
  // so a Settings result keeps its own record screen.
  if (parsed.status === "valid" && parsed.destination.family !== "settings") {
    const link = nativeDestination(parsed.destination);
    if (link.kind === "conversation") return link;
    if (link.kind === "screen") return detail(link.href);
  }
  return nearestScreen(workspace, result);
}

function nearestScreen(
  workspace: SearchableWorkspace,
  result: WorkspaceSearchResult,
): SearchDestination {
  const { id, kind, title } = result;
  // A closed or archived container lists nothing under the default open-work status.
  const closed = result.state ? { status: "all" } : {};
  switch (kind) {
    case "Event":
      return detail({ pathname: "/calendar-event", params: { id } });
    case "Calendar":
      return detail({ pathname: "/settings/calendar/source", params: { id } });
    case "Task":
      return detail({ pathname: "/task-editor", params: { id, kind: "task" } });
    case "Reminder":
      return detail({ pathname: "/task-editor", params: { id, kind: "reminder" } });
    case "List":
      return detail({
        pathname: "/task-browser",
        params: { title, view: "all", kind: "task", listId: id, ...closed },
      });
    case "Project":
      return detail({
        pathname: "/task-browser",
        params: { title, view: "all", kind: "task", projectId: id, ...closed },
      });
    case "Conversation":
      // A legacy result can lack a usable href. Open its thread without copying its subject
      // into navigation or interpreting words in the subject as search operators.
      if (idSchema.safeParse(id).success) return { kind: "conversation", id };
      return page(result.state ? "/mail/mailboxes" : "/mail");
    case "Mailbox":
      return page("/mail/mailboxes");
    case "Rule":
      return detail({ pathname: "/settings/mail/rule", params: { id } });
    case "Transaction":
      return detail({ pathname: "/finance-transaction", params: { id } });
    case "Account":
      return detail({ pathname: "/finance-account", params: { id } });
    case "Category":
      return detail(workspaceSettingsPath("finances"));
    case "Plan":
      return page("/finances/plan");
    default:
      return page(`/${workspace}`);
  }
}
