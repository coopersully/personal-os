import { fetch as expoFetch } from "expo/fetch";
import { createContext, type PropsWithChildren, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { actionToast } from "../../components/action-toast";
import { resetManagerDraft } from "../manager/conversation-draft";
import { createSession, resolveApiOrigin, type SessionState } from "./session";
import { sessionStorage } from "./storage";

export const mobileApiOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_API_URL ?? "https://nohmi-api.coopersully.me",
);
export const mobileAppOrigin = resolveApiOrigin(
  process.env.EXPO_PUBLIC_APP_URL ?? "https://nohmi.coopersully.me",
);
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
        if (next.status === "signedOut") resetManagerDraft();
        setState(next);
      },
    }),
  );
  useEffect(() => {
    void session
      .restore()
      .catch(() =>
        actionToast("Check session").error(
          "Couldn’t check your session. Check your connection and try again.",
        ),
      );
    const listener = AppState.addEventListener("change", (next) => {
      if (next === "active")
        void session
          .revalidate()
          .catch(() =>
            actionToast("Refresh session").error(
              "Couldn’t refresh your session. Check your connection.",
            ),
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
