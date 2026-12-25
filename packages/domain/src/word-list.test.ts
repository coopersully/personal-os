import { expect, it } from "vitest";
import { wordList } from "./word-list.js";

it("joins words the way American English lists are written", () => {
  const format = new Intl.ListFormat("en-US");
  for (const words of [[], ["Mail"], ["Mail", "Tasks"], ["Mail", "Tasks", "Calendar", "Finances"]])
    expect(wordList(words)).toBe(format.format(words));
});
