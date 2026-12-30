import { expect, it } from "vitest";
import { queryParams } from "./query-params";

it("merges owned query keys, explicitly clearing missing values without touching scope", () => {
  const next = queryParams("/tasks?view=all&tag=a%2Bb&q=two+words", new Set(["tag", "q", "when"]));
  expect(next).toStrictEqual({ tag: "a+b", q: "two words", when: undefined });
  expect(queryParams("/tasks", ["q"])).toStrictEqual({ q: undefined });
});
