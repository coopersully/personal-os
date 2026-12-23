import { workspaceAccess } from "@personal-os/client-features/navigation";
import {
  type AccountSetupStep,
  type AccountSetupWorkspace,
  accountSetupStepSchema,
  type User,
} from "@personal-os/domain";

/**
 * The first-time setup sequence (the web `features/setup/page.tsx`, NOH-156). Calendar or Mail
 * adds the provider steps, and an unverified email must be verified before them; Finances adds
 * its own step. An account limited to its own workspace has nothing to `choose`.
 */
export function setupSteps(
  workspaces: readonly AccountSetupWorkspace[],
  emailVerified: boolean,
  choose = true,
): AccountSetupStep[] {
  const providers = workspaces.includes("calendar") || workspaces.includes("mail");
  return [
    "welcome",
    ...(choose ? (["workspaces"] as const) : []),
    ...(providers
      ? ([...(emailVerified ? [] : (["verify_email"] as const)), "google", "icloud"] as const)
      : []),
    ...(workspaces.includes("finances") ? (["finances"] as const) : []),
    "ready",
  ];
}

/** The step before (-1) or after (1) `current`, clamped to the sequence. */
export function adjacentStep(
  current: AccountSetupStep,
  workspaces: readonly AccountSetupWorkspace[],
  emailVerified: boolean,
  direction: -1 | 1,
  choose = true,
): AccountSetupStep {
  const steps = setupSteps(workspaces, emailVerified, choose);
  const index = Math.max(0, steps.indexOf(current));
  return steps[Math.max(0, Math.min(steps.length - 1, index + direction))] ?? "ready";
}

/**
 * The step to show for a saved one: a verified account skips verification, and an unverified
 * one cannot reach the provider steps until it verifies.
 */
export function shownStep(
  saved: AccountSetupStep,
  workspaces: readonly AccountSetupWorkspace[],
  emailVerified: boolean,
): AccountSetupStep {
  if (emailVerified) return saved === "verify_email" ? "google" : saved;
  const providers = workspaces.includes("calendar") || workspaces.includes("mail");
  return providers && (saved === "google" || saved === "icloud") ? "verify_email" : saved;
}

/** Whether this visit replays setup from Settings rather than finishing it the first time. */
export function isReplay(user: User, search: string): boolean {
  const finished = user.setup.status === "complete" || user.setup.status === "dismissed";
  return (
    finished &&
    (new URLSearchParams(search).get("replay") === "1" || readSetupReplay(user.id) !== null)
  );
}

const replayKey = (userId: string) => `nohmi.setup-replay.${userId}`;

/**
 * A replay's step is a tab-local cursor, shared with the web host's key so either host resumes
 * it. Durable first-time progress stays on the server.
 */
export function readSetupReplay(userId: string): AccountSetupStep | null {
  try {
    const parsed = accountSetupStepSchema.safeParse(
      globalThis.sessionStorage?.getItem(replayKey(userId)),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeSetupReplay(userId: string, step: AccountSetupStep | null) {
  try {
    if (step === null) globalThis.sessionStorage?.removeItem(replayKey(userId));
    else globalThis.sessionStorage?.setItem(replayKey(userId), step);
  } catch {
    // Replay still works in memory when browser storage is unavailable.
  }
}

/** Where leaving setup goes: the account's home, or back to Settings for a replay. */
export function setupExit(
  replaying: boolean,
  destination?: string,
  access = workspaceAccess(undefined),
): string {
  if (replaying && (destination === undefined || destination === access.home))
    return access.full ? "/settings?page=profile&subpage=setup" : "/settings?page=profile";
  return destination ?? access.home;
}

/** The connector callback's result on a `/setup` return (D-12), or null when there is none. */
export function connectionReturn(
  search: string,
): { kind: "attempt"; id: string } | { kind: "restart" } | null {
  const params = new URLSearchParams(search);
  const id = params.get("connection_attempt");
  if (id) return { kind: "attempt", id };
  return params.get("connection_result") === "restart_required" ? { kind: "restart" } : null;
}

/**
 * The setup address without the callback's parameters or the replay flag (already kept in the
 * tab's replay cursor), so a reload never repeats either.
 */
export function withoutConnectionReturn(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("connection_attempt");
  params.delete("connection_result");
  params.delete("replay");
  const query = params.toString();
  return `/setup${query ? `?${query}` : ""}`;
}
