import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { dayWords } from "./today-glance.js";

/**
 * A connection that stopped bringing anything in, long enough that something may be missing. The
 * API decides this once, so the phone's notification and every page say the same thing.
 */
export const connectionProblemWorkspaceSchema = z.enum(["mail", "calendar", "finances"]);
export type ConnectionProblemWorkspace = z.infer<typeof connectionProblemWorkspaceSchema>;

export const connectionProblemSchema = z.object({
  /** The connected account, or the bank connection. */
  id: idSchema,
  provider: z.enum(["google", "icloud", "imap", "plaid"]),
  /** The address, or the bank. */
  name: z.string().min(1),
  /** Only the workspaces that are missing something. */
  workspaces: z.array(connectionProblemWorkspaceSchema).min(1),
  /** `reconnect` waits for the person. `wait` is the provider's trouble or nohmi's. */
  fix: z.enum(["reconnect", "wait"]),
  /** When every one of those workspaces last had everything; null when that never happened. */
  lastWorkedAt: isoDateTimeSchema.nullable(),
  /** One account at the bank, whose page signs in again. */
  financeAccountId: idSchema.nullable(),
});
export type ConnectionProblem = z.infer<typeof connectionProblemSchema>;

export const connectionProblemsSchema = z.object({ problems: z.array(connectionProblemSchema) });

const missing: Record<ConnectionProblemWorkspace, string> = {
  mail: "email",
  calendar: "events",
  finances: "transactions",
};
const workspaceOrder: readonly ConnectionProblemWorkspace[] = ["mail", "calendar", "finances"];

/** "New email isn’t arriving", "New email and events aren’t arriving". */
export function connectionProblemTitle(
  problems: readonly Pick<ConnectionProblem, "workspaces">[],
  /** On a workspace's own page, only what that workspace is missing. */
  only?: ConnectionProblemWorkspace,
): string {
  const affected = workspaceOrder.filter((workspace) =>
    only ? workspace === only : problems.some((problem) => problem.workspaces.includes(workspace)),
  );
  const names = affected.map((workspace) => missing[workspace]);
  const last = names.pop();
  const list = names.length ? `${names.join(", ")} and ${last}` : last;
  return `New ${list} ${affected.length === 1 && last === "email" ? "isn’t" : "aren’t"} arriving`;
}

const providerNames = { google: "Google", icloud: "Apple", imap: "The mail server" } as const;

/** What went wrong, in one sentence. */
export function connectionProblemReason({
  provider,
  name,
  fix,
}: Pick<ConnectionProblem, "provider" | "name" | "fix">): string {
  if (fix === "wait")
    return provider === "plaid"
      ? `nohmi can’t get through to ${name} right now.`
      : `nohmi can’t get through to ${name} right now, and keeps trying.`;
  return provider === "plaid"
    ? `${name} stopped letting nohmi in.`
    : `${providerNames[provider]} stopped letting nohmi into ${name}.`;
}

/** "No new email" and "Since 2:14 PM", short enough for one row on a phone. */
export function connectionProblemGap(
  { workspaces, lastWorkedAt }: Pick<ConnectionProblem, "workspaces" | "lastWorkedAt">,
  timeZone: string,
  now: Date,
  /** On a workspace's own page, only what that workspace is missing. */
  only?: ConnectionProblemWorkspace,
): { missing: string; since: string } {
  const names = workspaceOrder
    .filter((workspace) => (only ? workspace === only : workspaces.includes(workspace)))
    .map((workspace) => missing[workspace]);
  const gap = { missing: `No new ${names.join(" or ")}`, since: "Nothing yet" };
  if (!lastWorkedAt) return gap;
  const at = new Date(lastWorkedAt);
  // A connection can break overnight, so the time keeps its AM or PM.
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const when = dayWords(at, now, timeZone).trim() || clock.format(at).replace(/\s/g, " ");
  return { ...gap, since: `Since ${when}` };
}

/** The notification's words. It passes through Apple, so it names no address and no bank. */
export function connectionAlertBody(
  problems: readonly Pick<ConnectionProblem, "provider" | "workspaces" | "fix">[],
): string {
  const title = connectionProblemTitle(problems);
  const [first] = problems;
  if (problems.length !== 1 || !first)
    return `${title}. ${problems.length} connections need a look.`;
  const provider = first.provider === "plaid" ? "Your bank" : providerNames[first.provider];
  return first.fix === "reconnect"
    ? `${title}. ${provider} stopped letting nohmi in. Tap to reconnect.`
    : `${title}. nohmi can’t get through to ${provider.replace(/^(?:Your|The)/, (word) => word.toLowerCase())} right now.`;
}
