import { ApiClientError, createApiClient } from "@personal-os/api-client";
import type { LoginInput, RegisterInput, User } from "@personal-os/domain";
import type { createSession } from "./session";

/** Each Expo feature inherits the signed-in host transport, including the desktop Keychain bridge. */
export function createRendererSession(
  transport: { origin: string; fetch: typeof fetch },
  user: User,
  reload: () => void,
) {
  let epoch = 0;
  let current = true;
  const close = () => {
    if (!current) return;
    current = false;
    epoch++;
  };
  const api = createApiClient({
    baseUrl: transport.origin,
    fetch: async (input, init) => {
      if (!current) throw new Error("Your session changed. Please try again.");
      const generation = epoch;
      const response = await transport.fetch(input, init);
      if (!current || generation !== epoch)
        throw new Error("Your session changed. Please try again.");
      if (response.status === 401) {
        close();
        reload();
      }
      return response;
    },
  });
  const refresh = async () => {
    const me = await api.getMe();
    if (me.id !== user.id) {
      close();
      reload();
    }
  };
  const session = {
    epoch: () => epoch,
    api: () => api,
    acceptUserUpdate: (next: User, expected: number) => {
      if (!current || epoch !== expected || user.id !== next.id) return false;
      reload();
      return true;
    },
    restore: refresh,
    revalidate: refresh,
    validateInvitation: (inviteCode: string) => api.validateInvitation({ inviteCode }),
    recover: (email: string) => api.requestPasswordReset({ email }),
    register: async (input: RegisterInput) => {
      await api.register(input);
      close();
      reload();
    },
    login: async (input: LoginInput) => {
      await api.login(input);
      close();
      reload();
    },
    logout: async () => {
      try {
        await api.logout();
      } catch (error) {
        if (!(error instanceof ApiClientError && error.status === 401)) throw error;
      }
      close();
      reload();
    },
  } satisfies ReturnType<typeof createSession>;
  return {
    session,
    close,
    open: () => {
      current = true;
    },
  };
}
