import { createDropboxConnector, type DropboxCredentials, dropboxReach } from "./dropbox.js";

const now = new Date("2026-12-25T12:00:00Z");
const fresh: DropboxCredentials = {
  accessToken: "access",
  expiresAt: "2026-12-25T14:00:00.000Z",
  refreshToken: "refresh",
  scope: "account_info.read",
  tokenType: "bearer",
};
const expired = { ...fresh, expiresAt: "2026-12-25T11:00:00.000Z" };
const json = (value: unknown, status = 200) => Response.json(value, { status });
const refusal = (summary: string) => json({ error_summary: summary }, 409);

function setup(...responses: Response[]) {
  const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("No queued response");
    return next;
  });
  const connector = createDropboxConnector({
    clientId: "key",
    clientSecret: "secret",
    fetch,
    now: () => now,
    redirectUri: "https://api.example.com/v1/cloud-storage/callback/dropbox",
  });
  const sent = (index = 0) => ({
    url: String(fetch.mock.calls[index]?.[0]),
    body: String(fetch.mock.calls[index]?.[1]?.body),
  });
  return { connector, fetch, sent };
}
const metadata = (id: string, path: string) => ({
  ".tag": "file",
  id,
  name: path.split("/").at(-1),
  path_display: path,
  size: 12,
  server_modified: "2026-12-01T10:00:00Z",
  rev: `rev-${id}`,
});

it("asks for no more than each step needs", () => {
  const { connector } = setup();
  const scopes = (reach: Parameters<typeof connector.authorizationUrl>[2]) => {
    const url = new URL(connector.authorizationUrl("state", "challenge", reach));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("token_access_type")).toBe("offline");
    return url.searchParams.get("scope");
  };
  expect(scopes("totals")).toBe("account_info.read");
  expect(scopes("files")).toBe("account_info.read files.metadata.read");
  expect(scopes("read")).not.toContain("write");
  for (const reach of ["totals", "files", "read", "change"] as const)
    expect(dropboxReach(scopes(reach) ?? "")).toBe(reach);
  expect(dropboxReach("sharing.read")).toBeNull();
  const unset = createDropboxConnector({ clientId: "", clientSecret: "", redirectUri: "x" });
  expect(() => unset.authorizationUrl("s", "c", "totals")).toThrow("not configured");
});

it("trades a code for lasting access, and refuses access that would not last", async () => {
  const token = { access_token: "a", expires_in: 14_400, scope: "account_info.read" };
  const { connector, sent } = setup(json({ ...token, refresh_token: "r" }), json(token));
  await expect(connector.exchangeCode("code", "verifier")).resolves.toEqual({
    accessToken: "a",
    expiresAt: "2026-12-25T16:00:00.000Z",
    refreshToken: "r",
    scope: "account_info.read",
    tokenType: "bearer",
  });
  expect(sent().body).toContain("code_verifier=verifier");
  await expect(connector.exchangeCode("code", "verifier")).rejects.toMatchObject({
    code: "dropbox_refresh_token_missing",
  });
});

it("tells an ended sign-in from a wrong setup and from an outage", async () => {
  const { connector } = setup(
    json({ error: "invalid_grant" }, 400),
    json({ error: "invalid_client_id" }, 400),
    json({}, 503),
    json({}, 401),
  );
  await expect(connector.getSpace(expired)).rejects.toMatchObject({ disposition: "reconnect" });
  await expect(connector.getSpace(expired)).rejects.toMatchObject({ disposition: "operator" });
  await expect(connector.getSpace(expired)).rejects.toMatchObject({ disposition: "retry" });
  await expect(connector.getSpace(fresh)).rejects.toMatchObject({ disposition: "reconnect" });
});

it("renews access and keeps the lasting token Dropbox does not repeat", async () => {
  const { connector } = setup(
    json({ access_token: "new", expires_in: 100 }),
    json({ account_id: "dbid:1", email: "sam@example.test" }),
  );
  await expect(connector.getProfile(expired)).resolves.toMatchObject({
    credentials: { accessToken: "new", refreshToken: "refresh", scope: "account_info.read" },
    value: { email: "sam@example.test", id: "dbid:1" },
  });
});

it("reads the space of a person, a team and a person with a share of a team", async () => {
  const { connector } = setup(
    json({ used: 5, allocation: { ".tag": "individual", allocated: 10 } }),
    json({ used: 5, allocation: { ".tag": "team", allocated: 100, used: 60 } }),
    json({
      used: 5,
      allocation: {
        ".tag": "team",
        allocated: 100,
        used: 60,
        user_within_team_space_allocated: 20,
      },
    }),
  );
  const space = async () => (await connector.getSpace(fresh)).value;
  expect(await space()).toEqual({ totalBytes: 10, usedBytes: 5 });
  expect(await space()).toEqual({ totalBytes: 100, usedBytes: 60 });
  expect(await space()).toEqual({ totalBytes: 20, usedBytes: 5 });
});

it("lists files in order, so one that was deleted afterwards is gone", async () => {
  const { connector, sent } = setup(
    json({
      cursor: "one",
      has_more: true,
      entries: [
        metadata("id:a", "/Old/a.txt"),
        { ".tag": "folder", path_display: "/Old" },
        { ".tag": "deleted", path_display: "/old" },
        metadata("id:b", "/b.txt"),
        { ".tag": "file", path_display: "/note.paper" },
      ],
    }),
    refusal("reset/.."),
    refusal("path/not_found/.."),
  );
  const { value } = await connector.listFiles(fresh, null);
  expect(value).toMatchObject({ removed: ["/old"], cursor: "one", more: true });
  expect(value?.files).toEqual([
    {
      id: "id:b",
      path: "/b.txt",
      name: "b.txt",
      size: 12,
      modifiedAt: "2026-12-01T10:00:00Z",
      contentHash: null,
      revision: "rev-id:b",
    },
  ]);
  expect((await connector.listFiles(fresh, "one")).value).toBeNull();
  expect(sent(1).url).toContain("list_folder/continue");
  await expect(connector.listFiles(fresh, null)).rejects.toMatchObject({ category: "not_found" });
});

it("moves, trashes and restores one file, and says why it could not", async () => {
  const { connector, sent } = setup(
    json({ metadata: metadata("id:a", "/B/a (1).txt") }),
    json({}),
    json(metadata("id:a", "/a.txt")),
    refusal("to/insufficient_space/."),
    refusal("from_lookup/not_found/."),
    refusal("to/no_write_permission/."),
    json({}, 409),
  );
  expect((await connector.moveFile(fresh, "/a.txt", "/B/a.txt")).value.path).toBe("/B/a (1).txt");
  await connector.trashFile(fresh, "/a.txt", "rev-1");
  expect(sent(1).body).toBe('{"path":"/a.txt","parent_rev":"rev-1"}');
  expect((await connector.restoreFile(fresh, "/a.txt", "rev-1")).value.path).toBe("/a.txt");
  const move = () => connector.moveFile(fresh, "/a.txt", "/b.txt");
  await expect(move()).rejects.toThrow("no room");
  await expect(move()).rejects.toThrow("no longer in Dropbox");
  await expect(move()).rejects.toThrow("refused");
  await expect(move()).rejects.toThrow("refused");
});

it("finds a file by its id, and says when nothing is there", async () => {
  const { connector, sent } = setup(
    json(metadata("id:a", "/B/a.txt")),
    refusal("path/not_found/.."),
    json({ ".tag": "folder", path_display: "/B" }),
    refusal("path/restricted_content/.."),
    refusal("too_many_write_operations/.."),
  );
  expect((await connector.findFile(fresh, "id:a")).value?.path).toBe("/B/a.txt");
  expect(sent().body).toBe('{"path":"id:a"}');
  expect((await connector.findFile(fresh, "id:a")).value).toBeNull();
  await expect(connector.findFile(fresh, "/B")).rejects.toThrow("refused");
  await expect(connector.findFile(fresh, "/B")).rejects.toThrow("refused");
  await expect(connector.moveFile(fresh, "/a", "/b")).rejects.toMatchObject({
    disposition: "retry",
  });
});

it("reads only text, and only from Dropbox's own links", async () => {
  const link = "https://uc1.dl.dropboxusercontent.com/file";
  const { connector } = setup(
    json({ link }),
    new Response("hello"),
    new Response(new Uint8Array([0xff, 0xfe, 0x00])),
    new Response("a\0b"),
    new Response("x".repeat(101)),
    json({}, 500),
  );
  expect((await connector.openFile(fresh, "/a.txt")).value.url).toBe(link);
  expect(await connector.readText(link, 100)).toBe("hello");
  expect(await connector.readText(link, 100)).toBeNull();
  expect(await connector.readText(link, 100)).toBeNull();
  // Longer than asked for.
  expect(await connector.readText(link, 100)).toBeNull();
  await expect(connector.readText(link, 100)).rejects.toMatchObject({ disposition: "retry" });
  for (const other of ["https://evil.test/x", "http://uc1.dropboxusercontent.com/x"])
    await expect(connector.readText(other, 100)).rejects.toThrow("refused");
});

it("ends access, also when the person already did", async () => {
  const { connector, sent } = setup(
    json(null),
    json({}, 401),
    json({ error: "invalid_grant" }, 400),
    json({}, 500),
    json({}, 500),
  );
  await connector.revokeAccess(fresh);
  expect(sent().url).toContain("auth/token/revoke");
  await connector.revokeAccess(fresh);
  await connector.revokeAccess(expired);
  await expect(connector.revokeAccess(fresh)).rejects.toMatchObject({ disposition: "retry" });
  await expect(connector.revokeAccess(expired)).rejects.toMatchObject({ disposition: "retry" });
});
