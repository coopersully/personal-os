import { beforeEach, expect, it, vi } from "vitest";
import { noAnswers, readAnswers, writeAnswers } from "./answer-store";

const h = vi.hoisted(() => ({ stored: new Map<string, string>() }));
vi.mock("./template-storage", () => ({
  read: async (key: string) => h.stored.get(key) ?? null,
  write: async (key: string, value: string) => void h.stored.set(key, value),
}));
beforeEach(() => h.stored.clear());

it("keeps answers per person, with the oldest dropped", async () => {
  expect(await readAnswers("a")).toBe(noAnswers);
  const saved = await writeAnswers("a", {
    pairs: { one: "same" },
    declined: Array.from({ length: 12 }, (_, index) => `offer-${index}`),
    away: {
      zone: "America/Chicago",
      hide: { home: "America/New_York", since: "2026-12-24T17:00:00.000Z", until: null },
    },
  });
  expect(saved.declined).toHaveLength(10);
  expect(saved.declined.at(-1)).toBe("offer-11");
  expect(await readAnswers("a")).toEqual(saved);
  expect(await readAnswers("b")).toBe(noAnswers);
});

it("asks again rather than fail on a value it can't read", async () => {
  await writeAnswers("a", noAnswers);
  const [key] = h.stored.keys();
  h.stored.set(key as string, "{");
  expect(await readAnswers("a")).toBe(noAnswers);
  h.stored.set(
    key as string,
    JSON.stringify({ pairs: { one: "maybe", two: "different" }, declined: 4, away: {} }),
  );
  expect(await readAnswers("a")).toEqual({ pairs: { two: "different" }, declined: [], away: null });
  h.stored.set(key as string, "{}");
  expect(await readAnswers("a")).toEqual(noAnswers);
});

it("asks again about an older away answer, and remembers Keep them", async () => {
  await writeAnswers("a", noAnswers);
  const [key] = h.stored.keys();
  h.stored.set(key as string, JSON.stringify({ away: { zone: "America/Chicago", hidden: ["x"] } }));
  expect((await readAnswers("a")).away).toBeNull();
  const away = { zone: "America/Chicago", hide: null };
  expect((await writeAnswers("a", { ...noAnswers, away })).away).toEqual(away);
});
