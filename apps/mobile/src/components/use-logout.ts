import { useState } from "react";
import { useAuth } from "../features/auth/context";
import { actionToast, dismissToast } from "./action-toast";

/** Signs out once per press, and says so when it could not. */
export function useLogout() {
  const { session } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const logout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    const id = actionToast("Signing out…").loading();
    try {
      await session.logout();
      dismissToast(id);
    } catch {
      actionToast("Couldn’t sign out. Check your connection and try again.").error({ id });
    } finally {
      setSigningOut(false);
    }
  };
  return { logout, signingOut };
}
