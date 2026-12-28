import type { AccountSetupWorkspace } from "@personal-os/domain";
import * as SecureStore from "expo-secure-store";
import type { useAuth } from "./context";

type Session = ReturnType<typeof useAuth>["session"];
type Saved =
  /** Setup opened on this phone and wasn't finished, so it carries on at the next launch. */
  | { state: "opened" }
  /** The person left setup. The account may not know yet. */
  | { state: "left"; action: "dismiss" | "complete"; selected?: AccountSetupWorkspace[] };

const key = (userId: string) => `personal-os.mobile.first-setup.v1.${userId}`;
const remember = (userId: string, saved: Saved) =>
  SecureStore.setItemAsync(key(userId), JSON.stringify(saved));

async function recall(userId: string): Promise<Saved | null> {
  const saved = await SecureStore.getItemAsync(key(userId));
  if (!saved) return null;
  try {
    return JSON.parse(saved) as Saved;
  } catch {
    return null;
  }
}

const leftHere = new Set<string>();
/** The person left setup in this run, though their account may still say it is unfinished. */
export const hasLeftSetup = (userId: string) => leftHere.has(userId);

/** Tells the account how setup ended. Rejects when it could not. */
async function saveLeft(session: Session, { action, selected }: Extract<Saved, { state: "left" }>) {
  const epoch = session.epoch();
  const api = session.api();
  // Choices that never reached the account go first: saving progress would reopen a finished setup.
  if (selected)
    await api.updateAccountSetup({
      action: "progress",
      currentStep: "ready",
      selectedWorkspaces: selected,
    });
  session.acceptUserUpdate(await api.updateAccountSetup({ action }), epoch);
  if (action === "complete") {
    // These pages asked what Today's own first questions would, so it does not ask again.
    await api.recordTodaySetupStep("completed").catch(() => {});
  }
}

/**
 * Leaves setup whether or not the account can be reached. The phone remembers it first, so a save
 * that fails is tried again at the next launch and setup does not come back.
 */
export async function leaveSetup(
  session: Session,
  userId: string,
  action: "dismiss" | "complete",
  /** Choices the account never got, known once saves already on their way have ended. */
  unsaved: () => Promise<AccountSetupWorkspace[] | undefined>,
) {
  leftHere.add(userId);
  const left = { state: "left" as const, action };
  await remember(userId, left).catch(() => {});
  const selected = await unsaved();
  if (selected) {
    await remember(userId, { ...left, selected }).catch(() => {});
    return void (await saveLeft(session, { ...left, selected }).catch(() => {}));
  }
  await saveLeft(session, left).catch(() => {});
}

/**
 * Whether setup should open for an account whose setup is unfinished. An account can be in daily
 * use and still say that, because earlier versions had no setup on iPhone. Anything connected, a
 * task, or Today's own first questions mean it is not new, and setup stays away.
 */
export async function shouldOpenSetup(session: Session, userId: string): Promise<boolean> {
  const saved = await recall(userId);
  if (saved?.state === "left") {
    void saveLeft(session, saved).catch(() => {});
    return false;
  }
  if (saved?.state === "opened") return true;
  const today = await session.api().getTodaySetup();
  // Null means it could not be checked, which is not the same as nothing.
  if (today.status !== "not_started" || today.workspaceSetUp !== false) return false;
  // A phone that can’t save this still opens setup; it only won’t resume by itself.
  await remember(userId, { state: "opened" }).catch(() => {});
  return true;
}

/**
 * An account with only Finances has nothing to choose, so its first setup is Finances' own, which
 * starts at connecting a bank. It opens by itself once, while no bank is linked; with one linked,
 * Finances opens it.
 */
export async function shouldOpenFinanceSetup(session: Session, userId: string): Promise<boolean> {
  if (await recall(userId)) return false;
  const { completedAt, existingAccess, source } = await session.api().getFinanceOnboarding();
  if (completedAt !== null || existingAccess || source.state !== "missing") return false;
  await remember(userId, { state: "opened" });
  return true;
}
