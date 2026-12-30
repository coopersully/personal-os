import { workspaceAccess } from "@personal-os/client-features/navigation";
import { type AccountSetupStep, accountSetupStepSchema, type User } from "@personal-os/domain";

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
    return "/settings?page=profile";
  return destination ?? access.home;
}
