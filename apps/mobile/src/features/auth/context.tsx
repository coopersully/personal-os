import { fetch as expoFetch } from "expo/fetch";
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { actionToast } from "../../components/action-toast";
import { forgetToday } from "../briefing/saved-today";
import { resetManagerDraft } from "../manager/conversation-draft";
import { resetImport } from "../notes/import-state";
import { stopNoteSessions } from "../notes/open-sessions";
import { mobileApiOrigin } from "./origin";
import { bindForegroundRefresh } from "./query-lifecycle";
import { createSession, type SessionState } from "./session";
import { sessionStorage } from "./storage";

export { mobileApiOrigin, mobileAppOrigin } from "./origin";
export const SessionContext = createContext<{
  state: SessionState;
  session: ReturnType<typeof createSession>;
} | null>(null);
export function AuthProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<SessionState>({ status: "checking", user: null });
  const [session] = useState(() =>
    createSession({
      origin: mobileApiOrigin,
      storage: sessionStorage(mobileApiOrigin),
      fetch: expoFetch,
      onChange: (next) => {
        if (next.status === "signedOut") {
          resetManagerDraft();
          forgetToday();
          stopNoteSessions();
          resetImport();
        }
        setState(next);
      },
    }),
  );
  useEffect(() => bindForegroundRefresh(), []);
  useEffect(() => {
    void session
      .restore()
      .catch(() =>
        actionToast("Couldn’t check your session. Check your connection and try again.").error(),
      );
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active")
        void session
          .revalidate()
          .catch(() =>
            actionToast("Couldn’t refresh your session. Check your connection.").error(),
          );
    });
    return () => listener.remove();
  }, [session]);
  return <SessionContext.Provider value={{ state, session }}>{children}</SessionContext.Provider>;
}
export function useAuth() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("AuthProvider is missing.");
  return value;
}

/** Theme can render before authentication without creating a provider dependency. */
export function useOptionalAuth() {
  return useContext(SessionContext);
}
