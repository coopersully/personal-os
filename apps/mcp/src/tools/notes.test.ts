import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope, Note, NoteBlock } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "../server.js";

const id = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const mailId = "33333333-3333-4333-8333-333333333333";
const blocks: NoteBlock[] = [
  { id: "a", indent: 0, type: "heading", level: 2, text: "Before we go" },
  { id: "b", indent: 0, type: "record", record: { kind: "task", id: taskId } },
  { id: "c", indent: 0, type: "record", record: { kind: "mail", id: mailId } },
];
const note = {
  id,
  title: "Trip",
  kind: "page",
  blocks,
  pinnedAt: null,
  trashedAt: null,
} as unknown as Note;

function notesApi() {
  return {
    listNotes: vi.fn(async () => ({
      pages: [{ ...note, pinnedAt: "2026-12-25T00:00:00.000Z" }],
      nextOffset: null,
    })),
    listNotesAbout: vi.fn(async () => [note]),
    getNoteConnections: vi.fn(async () => ({
      linked: [],
      mentioned: [{ ...note, places: [{ block: "a", before: "Pick ", words: "trip", after: "" }] }],
      leads: [],
    })),
    getNote: vi.fn(async () => note),
    createNote: vi.fn(async () => ({ ...note, blocks: [] })),
    editNote: vi.fn(async () => note),
    updateNote: vi.fn(async () => note),
    trashNote: vi.fn(async () => ({ ...note, trashedAt: "2026-12-25T00:00:00.000Z" })),
    restoreNote: vi.fn(async () => note),
    resolveNoteRecords: vi.fn(async () => [
      { kind: "task", id: taskId, state: "ok", title: "Renew passport", detail: null, done: false },
      { kind: "mail", id: mailId, state: "no_access" },
    ]),
  };
}

async function connect(api: Record<string, unknown>, scopes: AccessScope[]) {
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set<AccessScope>(scopes),
    readOnly: false,
    timeZone: "America/New_York",
  });
  const client = new Client({ name: "notes-test", version: "1" });
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(st), client.connect(ct)]);
  onTestFinished(async () => {
    await client.close();
    await server.close();
  });
  return (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args });
}
const text = (output: { content?: unknown }) => JSON.stringify(output.content);
const both: AccessScope[] = ["notes:read", "notes:write"];

it("reads a page as Markdown with each record's title, and never a title it may not read", async () => {
  const api = notesApi();
  const call = await connect(api, both);
  const page = text(await call("get_note", { id }));
  expect(page).toContain("## Before we go");
  expect(page).toContain(`[Renew passport](nohmi:task/${taskId})`);
  expect(page).toContain("no_access");
  const withIds = text(await call("get_note", { id, format: "blocks" }));
  expect(withIds).toContain("Before we go");
  expect(withIds).not.toContain("markdown");
});

it("lists what to tidy, tidies one thing, and puts it back", async () => {
  const change = { kind: "title", pageId: id, title: "Packing" };
  const api = {
    ...notesApi(),
    getNoteUpkeep: vi.fn(async () => ({ questions: [], done: [] })),
    getNoteUpkeepWork: vi.fn(async () => ({ untitled: [{ id, begins: "Socks" }] })),
    tidyNotes: vi.fn(async () => ({ state: "done" })),
    undoNoteUpkeep: vi.fn(async () => null),
  };
  const call = await connect(api, both);
  expect(text(await call("get_notes_upkeep"))).toContain("Socks");
  expect(text(await call("tidy_notes", { change }))).toContain("done");
  expect(api.tidyNotes).toHaveBeenCalledWith(change);
  expect(text(await call("tidy_notes", { undo: taskId }))).toContain("undone");
  expect(api.undoNoteUpkeep).toHaveBeenCalledWith(taskId);
  expect((await call("tidy_notes", { change, undo: taskId })).isError).toBe(true);
  expect((await call("tidy_notes")).isError).toBe(true);
});

it("finds pages by words and by the record they are about", async () => {
  const api = notesApi();
  const call = await connect(api, both);
  expect(text(await call("search_notes", { q: "trip" }))).toContain("pinned");
  expect(api.listNotes).toHaveBeenCalledWith({ q: "trip", view: "recent", limit: 25, offset: 0 });
  expect(text(await call("list_notes_about", { kind: "task", id: taskId }))).toContain("Trip");
  expect(api.listNotesAbout).toHaveBeenCalledWith({ kind: "task", id: taskId });
  const around = text(await call("list_notes_about", { kind: "page", id }));
  expect(around).toContain("Pick ");
  expect(around).toContain("mentioned");
});

it("writes a page and edits it by block id", async () => {
  const api = notesApi();
  const call = await connect(api, both);
  await call("create_note", { title: "Trip", markdown: "Pack" });
  expect(api.createNote).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Trip", markdown: "Pack" }),
  );
  // A page without records asks nothing of the other workspaces.
  expect(api.resolveNoteRecords).not.toHaveBeenCalled();
  await call("edit_note", { id, edits: [{ action: "add", markdown: "- Socks" }] });
  expect(api.editNote).toHaveBeenCalledWith(id, {
    edits: [{ action: "add", markdown: "- Socks", at: "end" }],
  });
});

it("moves a page to Trash and back, with other changes first", async () => {
  const api = notesApi();
  const call = await connect(api, both);
  expect(text(await call("update_note", { id, title: "Trip 2", trashed: true }))).toContain(
    "trashedAt",
  );
  expect(api.updateNote).toHaveBeenCalledWith(id, { title: "Trip 2" });
  await call("update_note", { id, trashed: false });
  expect(api.restoreNote).toHaveBeenCalledWith(id);
  expect(api.getNote).toHaveBeenCalledWith(id);
  expect(api.updateNote).toHaveBeenCalledTimes(1);
});

it("cannot make a page private or public, and cannot write with read access", async () => {
  const api = notesApi();
  const call = await connect(api, both);
  expect((await call("update_note", { id, private: false })).isError).toBe(true);
  expect((await call("create_note", { title: "x", private: true })).isError).toBe(true);
  expect(api.updateNote).not.toHaveBeenCalled();
  expect(api.createNote).not.toHaveBeenCalled();
  const reader = await connect(api, ["notes:read"]);
  const refused = await reader("edit_note", {
    id,
    edits: [{ action: "remove", blockId: "a" }],
  }).catch(() => ({ isError: true }));
  expect(refused.isError).toBe(true);
  expect(api.editNote).not.toHaveBeenCalled();
});
