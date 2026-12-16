import { expect, it } from "vitest";
import { byDisplayName } from "./display-order";

it("keeps account ordering deterministic across reversed provider pages and equal visible names", () => {
  const values = [
    { name: "Zoo", id: "z" },
    { name: "card 11", id: "d" },
    { name: "Card 2", id: "c" },
    { name: "Alpha", id: "b" },
    { name: "alpha", id: "a" },
  ];
  const sorted = (rows: typeof values) =>
    byDisplayName(rows, (row) => row.name).map((row) => row.id);
  expect(sorted(values)).toEqual(["a", "b", "c", "d", "z"]);
  expect(sorted(values.toReversed())).toEqual(sorted(values));
  expect(values[0]?.id).toBe("z");
  expect(byDisplayName(["b", "a"], () => "shared")).toEqual(["a", "b"]);
});
