import type {
  AccountSetupStep,
  AccountSetupWorkspace,
  UpdateAccountSetupInput,
} from "@personal-os/domain";
import { useRef } from "react";
import { useAuth } from "../auth/context";

/**
 * Tells the account about each answer, in order, while the person goes on. A save that fails is
 * made up for by the next one, and `unsaved` says at the end whether the account is still behind.
 */
export function useSetupSaves() {
  const { session } = useAuth();
  const queue = useRef(Promise.resolve());
  const behind = useRef(false);
  const send = async (input: UpdateAccountSetupInput) => {
    const epoch = session.epoch();
    const saved = await session.api().updateAccountSetup(input);
    // A save that lands after the account changed is not this account's progress.
    return session.acceptUserUpdate(saved, epoch);
  };
  const later = (input: UpdateAccountSetupInput) => {
    queue.current = queue.current.then(async () => {
      behind.current = true;
      try {
        await send(input);
        behind.current = false;
      } catch {
        // Kept in `behind`.
      }
    });
  };
  return {
    send,
    progress: (currentStep: AccountSetupStep, selectedWorkspaces: AccountSetupWorkspace[]) =>
      later({ action: "progress", currentStep, selectedWorkspaces }),
    preferences: (selectedWorkspaces: AccountSetupWorkspace[]) =>
      later({ action: "preferences", selectedWorkspaces }),
    /** Waits for saves on their way, and says whether one of them never arrived. */
    unsaved: async () => {
      await queue.current;
      return behind.current;
    },
  };
}
