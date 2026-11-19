import { describe, expect, it } from "vitest";
import { collectionFixture } from "./collection-fixture";

describe("isolated prototype collections", () => {
  it("creates, edits, archives, and restores a list without touching another frame", async () => {
    const initial = { "task-lists": { items: [], nextCursor: null } };
    const frame = structuredClone(initial);
    const created = await collectionFixture(
      "/v1/task-lists",
      { method: "POST", body: JSON.stringify({ title: "Weekend" }) },
      frame,
    )?.json();
    const path = `/v1/task-lists/${created.taskList.id}`;
    const edited = await collectionFixture(
      path,
      { method: "PATCH", body: JSON.stringify({ title: "Home" }) },
      frame,
    )?.json();
    expect(edited.taskList.title).toBe("Home");
    const archived = await collectionFixture(`${path}/archive`, { method: "POST" }, frame)?.json();
    expect(archived.taskList.availability).toBe("archived");
    const restored = await collectionFixture(`${path}/restore`, { method: "POST" }, frame)?.json();
    expect(restored.taskList.deletedAt).toBeNull();
    expect(initial["task-lists"].items).toEqual([]);
  });
  it("does not manufacture successful results for missing records or unsupported APIs", () => {
    const collections = { reminders: { items: [], nextCursor: null } };
    expect(collectionFixture("/v1/reminders/missing", {}, collections)?.status).toBe(404);
    expect(collectionFixture("/v1/payments", { method: "POST" }, collections)).toBeUndefined();
  });
});
