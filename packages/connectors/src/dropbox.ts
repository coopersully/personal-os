import { z } from "zod";
import { ConnectorError, connectorHttpError } from "./failures.js";
import { providerFetch } from "./http.js";
import type { CredentialResult } from "./types.js";

export type DropboxCredentials = {
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
  scope: string;
  tokenType: string;
};

/** How far a sign-in reaches. Each step includes the ones before it. */
export type DropboxReach = "totals" | "files" | "read" | "change";
const reachScopes: Record<DropboxReach, readonly string[]> = {
  totals: ["account_info.read"],
  files: ["account_info.read", "files.metadata.read"],
  read: ["account_info.read", "files.metadata.read", "files.content.read"],
  change: ["account_info.read", "files.metadata.read", "files.content.read", "files.content.write"],
};

/** The furthest step a grant covers in full. */
export function dropboxReach(scope: string): DropboxReach | null {
  const held = new Set(scope.split(/\s+/));
  return (
    (["change", "read", "files", "totals"] as const).find((reach) =>
      reachScopes[reach].every((needed) => held.has(needed)),
    ) ?? null
  );
}

export type DropboxFile = {
  id: string;
  path: string;
  name: string;
  size: number;
  modifiedAt: string;
  contentHash: string | null;
  revision: string;
};
/** A page of what is there now. A removed path takes everything under it along. */
export type DropboxPage = {
  files: DropboxFile[];
  removed: string[];
  cursor: string;
  more: boolean;
};

export type DropboxConnector = {
  authorizationUrl: (state: string, codeChallenge: string, reach: DropboxReach) => string;
  exchangeCode: (
    code: string,
    codeVerifier: string,
    redirectUri?: string,
  ) => Promise<DropboxCredentials>;
  getProfile: (
    credentials: DropboxCredentials,
  ) => Promise<CredentialResult<{ email: string; id: string }>>;
  getSpace: (
    credentials: DropboxCredentials,
  ) => Promise<CredentialResult<{ totalBytes: number; usedBytes: number }>>;
  /** Everything, or only what changed since `cursor`. Null means the cursor expired: start over. */
  listFiles: (
    credentials: DropboxCredentials,
    cursor: string | null,
  ) => Promise<CredentialResult<DropboxPage | null>>;
  /** What is at a path, or where the file with this id is now. Null when nothing is. */
  findFile: (
    credentials: DropboxCredentials,
    pathOrId: string,
  ) => Promise<CredentialResult<DropboxFile | null>>;
  /** A link to the file's contents that stops working after four hours. */
  openFile: (
    credentials: DropboxCredentials,
    pathOrId: string,
  ) => Promise<CredentialResult<{ url: string }>>;
  /** What such a link leads to, as text. Null when it isn't plain text or is longer than that. */
  readText: (url: string, mostBytes: number) => Promise<string | null>;
  /** Moves or renames. A taken name gets a number, and the answer says where the file ended up. */
  moveFile: (
    credentials: DropboxCredentials,
    from: string,
    to: string,
  ) => Promise<CredentialResult<DropboxFile>>;
  /** Puts a file in Dropbox's deleted files, where it can be restored for 30 days. */
  trashFile: (
    credentials: DropboxCredentials,
    path: string,
    revision: string,
  ) => Promise<CredentialResult<null>>;
  restoreFile: (
    credentials: DropboxCredentials,
    path: string,
    revision: string,
  ) => Promise<CredentialResult<DropboxFile>>;
  revokeAccess: (credentials: DropboxCredentials) => Promise<void>;
};

const tokenSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().optional(),
  scope: z.string().default(""),
  token_type: z.string().default("bearer"),
});
const profileSchema = z.object({ account_id: z.string(), email: z.string() });
const spaceSchema = z.object({
  used: z.number().nonnegative(),
  allocation: z.object({
    ".tag": z.string(),
    allocated: z.number().nonnegative().default(0),
    used: z.number().nonnegative().optional(),
    user_within_team_space_allocated: z.number().nonnegative().default(0),
  }),
});
const fileSchema = z.object({
  id: z.string(),
  name: z.string(),
  path_display: z.string(),
  size: z.number().int().nonnegative(),
  server_modified: z.iso.datetime(),
  content_hash: z.string().optional(),
  rev: z.string(),
});
const listSchema = z.object({
  cursor: z.string(),
  entries: z.array(z.looseObject({ ".tag": z.string(), path_display: z.string().optional() })),
  has_more: z.boolean(),
});
const errorSchema = z.object({ error_summary: z.string() });

const file = (value: unknown): DropboxFile => {
  const entry = fileSchema.parse(value);
  return {
    id: entry.id,
    path: entry.path_display,
    name: entry.name,
    size: entry.size,
    modifiedAt: entry.server_modified,
    contentHash: entry.content_hash ?? null,
    revision: entry.rev,
  };
};

const api = "https://api.dropboxapi.com";

export function createDropboxConnector(options: {
  clientId: string;
  clientSecret: string;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  redirectUri: string;
}): DropboxConnector {
  const request = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());

  function requireConfiguration(): void {
    if (!options.clientId || !options.clientSecret)
      throw new ConnectorError({
        category: "configuration",
        code: "dropbox_not_configured",
        disposition: "operator",
        message: "Dropbox is not configured.",
        status: 503,
      });
  }

  async function exchange(parameters: Record<string, string>): Promise<DropboxCredentials> {
    requireConfiguration();
    const response = await providerFetch(request, `${api}/oauth2/token`, {
      body: new URLSearchParams(parameters),
      headers: {
        authorization: `Basic ${Buffer.from(`${options.clientId}:${options.clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      method: "POST",
    });
    if (response.status === 400) {
      const { data } = z.object({ error: z.string() }).safeParse(await response.json());
      const ended = data?.error === "invalid_grant";
      throw new ConnectorError({
        category: ended ? "authorization" : "configuration",
        code: ended ? "dropbox_authorization_failed" : "dropbox_configuration_invalid",
        disposition: ended ? "reconnect" : "operator",
        message: ended
          ? "Dropbox authorization is no longer valid."
          : "Dropbox is not configured correctly.",
        status: 400,
      });
    }
    if (!response.ok) throw await connectorHttpError(response, "dropbox");
    const token = tokenSchema.parse(await response.json());
    return {
      accessToken: token.access_token,
      expiresAt: new Date(now().getTime() + token.expires_in * 1_000).toISOString(),
      refreshToken: token.refresh_token ?? "",
      scope: token.scope,
      tokenType: token.token_type,
    };
  }

  async function validCredentials(credentials: DropboxCredentials): Promise<DropboxCredentials> {
    if (Date.parse(credentials.expiresAt) > now().getTime() + 60_000) return credentials;
    const refreshed = await exchange({
      grant_type: "refresh_token",
      refresh_token: credentials.refreshToken,
    });
    // A renewal repeats neither the lasting token nor, always, what it covers.
    return {
      ...refreshed,
      refreshToken: refreshed.refreshToken || credentials.refreshToken,
      scope: refreshed.scope || credentials.scope,
    };
  }

  /** Every Dropbox call is a POST. A 409 is Dropbox's own answer about the file, not a failure. */
  async function call(credentials: DropboxCredentials, route: string, input: unknown) {
    const current = await validCredentials(credentials);
    const response = await providerFetch(request, `${api}/2/${route}`, {
      body: JSON.stringify(input),
      headers: {
        authorization: `Bearer ${current.accessToken}`,
        "content-type": "application/json",
      },
      method: "POST",
    });
    if (response.status === 409) {
      const refusal = errorSchema.safeParse(await response.json().catch(() => null)).data;
      return { credentials: current, refusal: refusal?.error_summary ?? "unknown", value: null };
    }
    if (!response.ok) throw await connectorHttpError(response, "dropbox");
    return { credentials: current, refusal: null, value: (await response.json()) as unknown };
  }

  /** Dropbox names the reason with codes such as `path_lookup/not_found/..`. */
  function refused(reason: string): ConnectorError {
    const missing = reason.includes("not_found");
    const full = reason.includes("insufficient_space");
    if (reason.includes("too_many_write_operations"))
      return new ConnectorError({
        category: "temporary",
        code: "dropbox_busy",
        disposition: "retry",
        message: "Dropbox is busy with other changes.",
        status: 409,
      });
    return new ConnectorError({
      category: missing ? "not_found" : "rejected",
      code: missing ? "dropbox_file_missing" : full ? "dropbox_full" : "dropbox_refused",
      disposition: "operator",
      message: missing
        ? "That file is no longer in Dropbox."
        : full
          ? "Dropbox has no room for that."
          : "Dropbox refused that change.",
      status: 409,
    });
  }

  async function answered(credentials: DropboxCredentials, route: string, input: unknown) {
    const result = await call(credentials, route, input);
    if (result.refusal) throw refused(result.refusal);
    return result;
  }

  return {
    authorizationUrl(state, codeChallenge, reach) {
      requireConfiguration();
      const url = new URL("https://www.dropbox.com/oauth2/authorize");
      url.search = new URLSearchParams({
        client_id: options.clientId,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        redirect_uri: options.redirectUri,
        response_type: "code",
        scope: reachScopes[reach].join(" "),
        state,
        token_access_type: "offline",
      }).toString();
      return url.toString();
    },
    async exchangeCode(code, codeVerifier, redirectUri = options.redirectUri) {
      const credentials = await exchange({
        code,
        code_verifier: codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      });
      if (!credentials.refreshToken)
        throw new ConnectorError({
          category: "invalid_response",
          code: "dropbox_refresh_token_missing",
          disposition: "operator",
          message: "Dropbox did not return lasting access.",
          status: 400,
        });
      return credentials;
    },
    async getProfile(credentials) {
      const result = await answered(credentials, "users/get_current_account", null);
      const profile = profileSchema.parse(result.value);
      return {
        credentials: result.credentials,
        value: { email: profile.email, id: profile.account_id },
      };
    },
    async getSpace(credentials) {
      const result = await answered(credentials, "users/get_space_usage", null);
      const { used, allocation } = spaceSchema.parse(result.value);
      // A team shares one allowance, unless the team gave this person a share of their own.
      const own = allocation.user_within_team_space_allocated;
      const shared = allocation[".tag"] === "team" && !own;
      return {
        credentials: result.credentials,
        value: {
          totalBytes: own || allocation.allocated,
          usedBytes: shared ? (allocation.used ?? used) : used,
        },
      };
    },
    async listFiles(credentials, cursor) {
      const result = await call(
        credentials,
        cursor ? "files/list_folder/continue" : "files/list_folder",
        cursor ? { cursor } : { path: "", recursive: true, limit: 2_000 },
      );
      if (result.refusal) {
        if (cursor && result.refusal.startsWith("reset"))
          return { credentials: result.credentials, value: null };
        throw refused(result.refusal);
      }
      const page = listSchema.parse(result.value);
      // Dropbox sends changes in order, so a file added and then deleted is gone.
      const removed: string[] = [];
      let files: DropboxFile[] = [];
      for (const entry of page.entries) {
        if (entry[".tag"] === "deleted" && entry.path_display) {
          const path = entry.path_display.toLowerCase();
          removed.push(entry.path_display);
          files = files.filter(({ path: at }) => !`${at.toLowerCase()}/`.startsWith(`${path}/`));
        }
        // Online-only documents such as Paper report no size and cannot be moved as files.
        else if (entry[".tag"] === "file" && fileSchema.safeParse(entry).success)
          files.push(file(entry));
      }
      return {
        credentials: result.credentials,
        value: {
          files,
          removed,
          cursor: page.cursor,
          more: page.has_more,
        },
      };
    },
    async findFile(credentials, pathOrId) {
      const result = await call(credentials, "files/get_metadata", { path: pathOrId });
      if (result.refusal) {
        const reason = refused(result.refusal);
        if (reason.category === "not_found") return { ...result, value: null };
        throw reason;
      }
      const entry = fileSchema.safeParse(result.value);
      if (!entry.success) throw refused("not_a_file");
      return { credentials: result.credentials, value: file(entry.data) };
    },
    async openFile(credentials, path) {
      const result = await answered(credentials, "files/get_temporary_link", { path });
      return {
        credentials: result.credentials,
        value: { url: z.object({ link: z.url() }).parse(result.value).link },
      };
    },
    async readText(url, mostBytes) {
      const { hostname, protocol } = new URL(url);
      if (protocol !== "https:" || !hostname.endsWith(".dropboxusercontent.com"))
        throw refused("unexpected_link");
      const response = await providerFetch(request, url, { redirect: "error" });
      if (!response.ok) throw await connectorHttpError(response, "dropbox");
      const chunks: Uint8Array[] = [];
      let size = 0;
      // The size nohmi knows can be hours old, so the file itself decides.
      const reader = response.body?.getReader();
      for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
        size += part.value.byteLength;
        if (size > mostBytes) {
          await reader?.cancel();
          return null;
        }
        chunks.push(part.value);
      }
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
        return text.includes("\0") ? null : text;
      } catch {
        return null;
      }
    },
    async moveFile(credentials, from, to) {
      const result = await answered(credentials, "files/move_v2", {
        from_path: from,
        to_path: to,
        autorename: true,
      });
      return {
        credentials: result.credentials,
        value: file(z.object({ metadata: z.unknown() }).parse(result.value).metadata),
      };
    },
    async trashFile(credentials, path, revision) {
      // The revision stops nohmi from deleting a file someone changed a moment ago.
      const result = await answered(credentials, "files/delete_v2", {
        path,
        parent_rev: revision,
      });
      return { credentials: result.credentials, value: null };
    },
    async restoreFile(credentials, path, revision) {
      const result = await answered(credentials, "files/restore", { path, rev: revision });
      return { credentials: result.credentials, value: file(result.value) };
    },
    async revokeAccess(credentials) {
      requireConfiguration();
      let current: DropboxCredentials;
      try {
        current = await validCredentials(credentials);
      } catch (error) {
        // Access the person already ended at Dropbox has nothing left to withdraw.
        if (error instanceof ConnectorError && error.category === "authorization") return;
        throw error;
      }
      // This ends the lasting token along with the one it is called with.
      const response = await providerFetch(request, `${api}/2/auth/token/revoke`, {
        headers: { authorization: `Bearer ${current.accessToken}` },
        method: "POST",
      });
      if (!response.ok && response.status !== 401)
        throw await connectorHttpError(response, "dropbox");
      await response.body?.cancel().catch(() => undefined);
    },
  };
}
