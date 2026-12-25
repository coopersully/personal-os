import { ApiClientError, createApiClient } from "@personal-os/api-client";
import type { ClientTransport } from "@personal-os/client-features/session";
import type { LoginInput, RegisterInput, User } from "@personal-os/domain";
import type { createSession, SessionState } from "../auth/session";

/** The browser's API origin: the configured base, or this page's origin when it is proxied. */
export function browserApiOrigin(
  configured = process.env.EXPO_PUBLIC_API_BASE_URL,
  page = window.location.origin,
): string {
  return new URL(configured || page, page).origin;
}

/**
 * The cookie session of the Expo browser shell, with the same surface as the iPhone Keychain
 * session (`createSession`) so every Expo feature reads `useAuth()` unchanged. The browser holds
 * no credential: the API's HttpOnly cookie is the session. Each sign-in or sign-out starts a new
 * epoch, and a request from an older epoch, or one the API answers 401, cannot reach the
 * account that replaced it.
 */
export function createBrowserSession(options: {
  origin: string;
  fetch?: typeof globalThis.fetch;
  /** `desktop-bridge` inside the Mac app, where the native host holds the session. */
  kind?: "browser-cookie" | "desktop-bridge";
  onChange: (state: SessionState) => void;
}) {
  const send = options.fetch ?? globalThis.fetch.bind(globalThis);
  let epoch = 0;
  let owner: string | undefined;
  let busy = false;
  let userVersion = 0;
  const signedOut = () => {
    owner = undefined;
    epoch += 1;
    options.onChange({ status: "signedOut", user: null });
  };
  const owned = (generation: number): typeof fetch => {
    return async (input, init) => {
      if (generation !== epoch) throw new Error("Your session changed. Please try again.");
      const response = await send(input, init);
      if (generation !== epoch) throw new Error("Your session changed. Please try again.");
      if (response.status === 401 && owner) signedOut();
      return response;
    };
  };
  // Unowned reads and sign-in calls: they decide the session rather than belong to one.
  const client = () => createApiClient({ baseUrl: options.origin, fetch: send });
  let inFlight: Promise<void> = Promise.resolve();
  const exclusive = (action: () => Promise<void>) => {
    if (busy) return Promise.reject(new Error("A session operation is already in progress."));
    busy = true;
    const run = (async () => {
      try {
        await action();
      } finally {
        busy = false;
      }
    })();
    inFlight = run.catch(() => undefined);
    return run;
  };
  // A restore asked for during another operation (a server change in the Mac app, say) waits
  // for it and then reads, so the newer request is never dropped. Concurrent asks share one read.
  let queuedRestore: Promise<void> | null = null;
  const restore = (): Promise<void> => {
    if (!busy) return exclusive(() => read(true));
    queuedRestore ??= inFlight.then(() => {
      queuedRestore = null;
      return restore();
    });
    return queuedRestore;
  };
  const accept = (user: User, newSession = false) => {
    // A different tab can replace the cookie without a local sign-out. Explicit sign-in
    // also replaces the session when it returns the very same account.
    if (newSession || owner !== user.id) epoch += 1;
    owner = user.id;
    userVersion += 1;
    options.onChange({ status: "signedIn", user });
  };
  const read = async (reportChecking: boolean) => {
    if (reportChecking) options.onChange({ status: "checking", user: null });
    try {
      const version = userVersion;
      const user = await client().getMe();
      if (version === userVersion) accept(user);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) signedOut();
      else {
        if (reportChecking) options.onChange({ status: "unavailable", user: null });
        throw error;
      }
    }
  };
  return {
    epoch: () => epoch,
    acceptUserUpdate: (user: User, expectedEpoch: number) => {
      if (owner !== user.id || epoch !== expectedEpoch) return false;
      userVersion += 1;
      options.onChange({ status: "signedIn", user });
      return true;
    },
    api: () => {
      if (!owner) throw new Error("Sign in to continue.");
      return createApiClient({ baseUrl: options.origin, fetch: owned(epoch) });
    },
    transport: (): ClientTransport => {
      if (!owner) throw new Error("Sign in to continue.");
      return {
        kind: options.kind ?? "browser-cookie",
        origin: options.origin,
        fetch: owned(epoch),
      };
    },
    /** Reads the cookie session: signed in, signed out on 401, else unavailable (and throws). */
    restore,
    /** Re-reads the account without leaving the screen; a failure other than 401 throws. */
    revalidate: () => (busy || !owner ? Promise.resolve() : exclusive(() => read(false))),
    login: (input: LoginInput) =>
      exclusive(async () => {
        accept(await client().login(input), true);
      }),
    logout: () =>
      exclusive(async () => {
        try {
          await client().logout();
        } catch (error) {
          if (!(error instanceof ApiClientError && error.status === 401)) throw error;
        }
        signedOut();
      }),
    /** After the account itself was deleted: the API ended the session and cleared its cookie. */
    accountDeleted: () =>
      exclusive(async () => {
        // The Mac app holds the session itself. It lets go on sign-out, or, when sign-out waits for
        // rituals that can no longer sync, on the 401 any read now gets.
        if (options.kind === "desktop-bridge")
          await client()
            .logout()
            .catch(() => client().getMe())
            .catch(() => undefined);
        signedOut();
      }),
    /** Redeems an invitation and signs in as the new account (the API sets the cookie). */
    register: (input: RegisterInput) =>
      exclusive(async () => {
        accept(await client().register(input), true);
      }),
    /** Whether an invitation code can still be redeemed, and who it was emailed to; never redeems. */
    invitationDetails: (inviteCode: string) => client().invitationDetails({ inviteCode }),
    /** Texts the code an emailed invitation needs, and returns the challenge to redeem it with. */
    verifyInvitationPhone: (inviteCode: string, phone: string) =>
      client().startInvitationPhoneVerification({ inviteCode, phone }),
    recover: (email: string) => client().requestPasswordReset({ email }),
    /** Confirms an email verification link and signs in as its account. */
    confirmEmail: (token: string) =>
      exclusive(async () => {
        accept(await client().confirmEmailVerification({ token }), true);
      }),
    /** Resets the password from a reset link. The reset revokes every session, so this one ends. */
    resetPassword: (token: string, password: string, disconnectAgents = false) =>
      exclusive(async () => {
        await client().resetPassword({ token, password, disconnectAgents });
        if (owner) signedOut();
      }),
  } satisfies ReturnType<typeof createSession> & Record<string, unknown>;
}

export type BrowserSession = ReturnType<typeof createBrowserSession>;
