import type { SessionState } from "../auth/session";
import type { ShellGate } from "./gate";

type BootWindow = Window & { nohmiSignupCode?: string };

/**
 * The code an emailed invitation link (`/signup#inviteCode=…`) carried, once. `signup-link.js`
 * takes it out of the address before the app starts and leaves it on the window; when that script
 * did not run, the fragment is read here and removed, keeping the return target in the query.
 */
export function takeInvitationLink(): string | undefined {
  const boot = window as BootWindow;
  const { hash, pathname, search } = window.location;
  const linked = new URLSearchParams(hash.slice(1)).get("inviteCode");
  if (linked !== null)
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  const code = linked ?? boot.nohmiSignupCode;
  delete boot.nohmiSignupCode;
  return code && /^[A-Z0-9]{8}$/i.test(code) ? code.toUpperCase() : undefined;
}

/** Drops a pending invitation, so one that was not used cannot fill a later sign-up. */
export function discardInvitationLink(): void {
  delete (window as BootWindow).nohmiSignupCode;
}

/**
 * Whether where the shell settled ends a pending invitation: a signed-in account, a recovery or
 * verification link, or a signed-out page other than sign-up. While the session is still being
 * checked nothing has settled, so the emailed code is kept.
 */
export function endsInvitation(status: SessionState["status"], gate: ShellGate): boolean {
  if (gate.kind === "token" || status === "signedIn") return true;
  return status === "signedOut" && !(gate.kind === "sign-in" && gate.screen === "register");
}
