import { createApiClient } from "../client.js";

const id = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
const page = { id, title: "Trip" };

function fixture(reply: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () =>
    reply === undefined ? new Response(null, { status: 204 }) : Response.json(reply),
  );
  const api = createApiClient({ baseUrl: "https://example.test", token: "test-token", fetch });
  const sent = () => {
    const [url, init] = fetch.mock.calls[0] ?? [];
    return {
      path: String(url).replace("https://example.test", ""),
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
  };
  return { api, sent };
}
type Api = ReturnType<typeof fixture>["api"];

const root = "/v1/notes/pages";
const pageCalls: [string, (api: Api) => Promise<unknown>, object][] = [
  ["getNote", (api) => api.getNote(id), { path: `${root}/${id}`, method: "GET" }],
  [
    "createNote",
    (api) => api.createNote({ title: "Trip" }),
    { path: root, method: "POST", body: { title: "Trip" } },
  ],
  [
    "saveNote",
    (api) => api.saveNote(id, { baseRevision: 3, title: "Trip", blocks: [] }),
    {
      path: `${root}/${id}/content`,
      method: "PUT",
      body: { baseRevision: 3, title: "Trip", blocks: [] },
    },
  ],
  [
    "editNote",
    (api) => api.editNote(id, { edits: [{ action: "remove", blockId: "a" }] }),
    {
      path: `${root}/${id}/edits`,
      method: "POST",
      body: { edits: [{ action: "remove", blockId: "a" }] },
    },
  ],
  [
    "updateNote",
    (api) => api.updateNote(id, { pinned: true }),
    { path: `${root}/${id}`, method: "PATCH", body: { pinned: true } },
  ],
  ["trashNote", (api) => api.trashNote(id), { path: `${root}/${id}/trash`, method: "POST" }],
  ["restoreNote", (api) => api.restoreNote(id), { path: `${root}/${id}/restore`, method: "POST" }],
  [
    "restoreNoteVersion",
    (api) => api.restoreNoteVersion(id, versionId),
    { path: `${root}/${id}/versions/${versionId}/restore`, method: "POST" },
  ],
];

it.each(pageCalls)("%s returns the page it asked for", async (_name, call, request) => {
  const { api, sent } = fixture({ page });
  expect(await call(api)).toEqual(page);
  expect(sent()).toEqual(expect.objectContaining(request));
});

it("lists pages with only the filters that were given", async () => {
  const { api, sent } = fixture({ pages: [page], nextOffset: null });
  expect(await api.listNotes({ view: "all", q: "", limit: 20 })).toEqual({
    pages: [page],
    nextOffset: null,
  });
  expect(sent().path).toBe(`${root}?view=all&limit=20`);
  const plain = fixture({ pages: [], nextOffset: null });
  await plain.api.listNotes();
  expect(plain.sent().path).toBe(root);
});

it("reads a page's history and deletes it for good", async () => {
  const list = fixture({ versions: [{ id: versionId }] });
  expect(await list.api.listNoteVersions(id)).toEqual([{ id: versionId }]);
  const one = fixture({ version: { id: versionId, blocks: [] } });
  expect(await one.api.getNoteVersion(id, versionId)).toEqual({ id: versionId, blocks: [] });
  expect(one.sent().path).toBe(`${root}/${id}/versions/${versionId}`);
  const gone = fixture(undefined);
  await gone.api.deleteNoteForever(id);
  expect(gone.sent()).toMatchObject({ path: `${root}/${id}`, method: "DELETE" });
});

it("reads records and the pages about one", async () => {
  const about = fixture({ pages: [page] });
  expect(await about.api.listNotesAbout({ kind: "task", id })).toEqual([page]);
  expect(about.sent().path).toBe(`/v1/notes/about/task/${id}`);
  const records = [{ kind: "task" as const, id }];
  const resolve = fixture({ records });
  expect(await resolve.api.resolveNoteRecords(records)).toEqual(records);
  expect(resolve.sent()).toMatchObject({ method: "POST", body: { records } });
  const all = fixture({ records });
  // A page can point at more than one request may ask about, so it takes two.
  const many = Array.from({ length: 501 }, () => ({ kind: "task" as const, id }));
  expect(await all.api.resolveNoteRecords(many)).toHaveLength(2);
  const find = fixture({ records });
  expect(await find.api.searchNoteRecords("pass port", "task")).toEqual(records);
  expect(find.sent().path).toBe("/v1/notes/records?q=pass+port&kind=task");
});
