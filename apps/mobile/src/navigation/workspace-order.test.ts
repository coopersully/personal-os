import { readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { ownerOf, workspaceOrder } from "./workspace-order";

const pagesIn = (folder: string) => {
  try {
    return readdirSync(new URL(`../app/${folder}`, import.meta.url))
      .filter((file) => file.endsWith(".tsx") && !file.startsWith("_"))
      .map((file) => file.split(".")[0]);
  } catch {
    // Calendar is a single page.
    return [];
  }
};

it("knows which addresses open above the workspaces", () => {
  for (const workspace of workspaceOrder.slice(1)) {
    const above = pagesIn(workspace);
    // Every page of Notes is inside it.
    if (workspace !== "notes") expect(above.length).toBeGreaterThan(0);
    for (const page of above) expect(ownerOf(`/${workspace}/${page}`)).toBeNull();
    for (const page of pagesIn(`(workspaces)/${workspace}`))
      expect(ownerOf(`/${workspace}/${page}`)).toBe(workspace);
    expect(ownerOf(`/${workspace}`)).toBe(workspace);
  }
  expect(ownerOf("/")).toBe("index");
  expect(ownerOf("/settings")).toBeNull();
});
