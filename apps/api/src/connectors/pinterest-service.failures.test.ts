import type { Database } from "@personal-os/database";
import { describe, expect, it, vi } from "vitest";
import { createPinterestService } from "./pinterest-service.js";

function databaseWithBoard(boardUrl: string | null) {
  const update = vi.fn();
  const insert = vi.fn();
  const db = {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [{ boardUrl }] }) }),
    }),
    update,
    insert,
  } as unknown as Database;
  return { db, update, insert };
}

const board = "https://www.pinterest.com/example/mindset/";

describe("Pinterest wallpaper provider failures", () => {
  it("reports a temporarily unavailable board without saving settings", async () => {
    const { db, update, insert } = databaseWithBoard(board);
    const service = createPinterestService({
      db,
      fetch: vi.fn().mockResolvedValue(new Response("Unavailable", { status: 503 })),
    });
    await expect(service.updateSettings("user-1", { boardUrl: board })).rejects.toMatchObject({
      code: "service_unavailable",
      message: "Pinterest could not load that public board right now.",
    });
    expect(update).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it("reports a transport failure as an unavailable board on save and refresh", async () => {
    const { db, update } = databaseWithBoard(board);
    const service = createPinterestService({
      db,
      fetch: vi.fn().mockRejectedValue(new TypeError("socket hang up")),
    });
    await expect(service.updateSettings("user-1", { boardUrl: board })).rejects.toMatchObject({
      code: "service_unavailable",
    });
    await expect(service.pins("user-1", 4)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    expect(update).not.toHaveBeenCalled();
  });
});
