import { describe, expect, it } from "vitest";
import { workspaceDefinitions } from "./manifest.js";

describe("workspace navigation ownership", () => {
  it("keeps the five workspace defaults in a stable order", () => {
    expect(workspaceDefinitions.map(({ id }) => id)).toEqual([
      "today",
      "calendar",
      "tasks",
      "mail",
      "finances",
    ]);
  });
});
