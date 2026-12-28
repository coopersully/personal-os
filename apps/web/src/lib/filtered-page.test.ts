import { filteredPage } from "./filtered-page";

const signal = new AbortController().signal;
it("leaves single-value paging alone and scans through empty pages in server order", async () => {
  const read = vi.fn(async (cursor: string | null) =>
    cursor ? { items: [5, 1, 3], nextCursor: "more" } : { items: [4], nextCursor: "next" },
  );
  expect(await filteredPage(null, read, null, signal)).toEqual({ items: [4], nextCursor: "next" });
  expect(await filteredPage(null, read, (i) => i !== 4 && i !== 1, signal)).toEqual({
    items: [5, 3],
    nextCursor: "more",
  });
  expect(read.mock.calls).toEqual([[null], [null], ["next"]]);
});
it("bounds sparse requests, preserves the resume cursor, and reaches a real end", async () => {
  const read = vi.fn(async (cursor: string | null) => ({
    items: [0],
    nextCursor: cursor === "4" ? null : String(Number(cursor) + 1),
  }));
  expect(await filteredPage(null, read, () => false, signal)).toEqual({
    items: [],
    nextCursor: "4",
  });
  expect(read).toHaveBeenCalledTimes(4);
  expect(await filteredPage("4", read, () => false, signal)).toEqual({
    items: [],
    nextCursor: null,
  });
});
it("stops on a cursor cycle or cancellation", async () => {
  const read = vi.fn(async () => ({ items: [], nextCursor: "again" }));
  await expect(filteredPage(null, read, () => false, signal)).rejects.toThrow("could not advance");
  const abort = new AbortController();
  abort.abort(new Error("changed filter"));
  await expect(filteredPage(null, read, () => false, abort.signal)).rejects.toThrow(
    "changed filter",
  );
  expect(read).toHaveBeenCalledTimes(2);
});
