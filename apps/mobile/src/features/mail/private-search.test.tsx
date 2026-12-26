// @vitest-environment jsdom
import { createRequire } from "node:module";
import { renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { clearInboxSearch, readMailSearch, usePrivateMailSearch } from "./private-search";

vi.mock("react", async () => {
  const { createRequire: from } = await import("node:module");
  return from(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire: from } = await import("node:module");
  return from(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const { QueryClient, QueryClientProvider } = createRequire(
  `${process.cwd()}/apps/web/package.json`,
)("@tanstack/react-query") as typeof import("@tanstack/react-query");

function search(owner: string | undefined, epoch = 0) {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => usePrivateMailSearch(owner, epoch), { wrapper }).result };
}

it("puts only an opaque reference in the address and reads it back for its owner", () => {
  const { client, current } = search("owner-1", 3);
  const route = current.save("medical results", ["account-1"]);
  expect(route).toMatch(/^~mail-search-/);
  expect(route).not.toContain("medical");
  expect(current.read(route)).toBe("medical results");
  expect(current.accounts(route)).toEqual(["account-1"]);
  expect(readMailSearch(client, "owner-2", 3, route)).toBeUndefined();
  expect(readMailSearch(client, "owner-1", 4, route)).toBeUndefined();
  expect(readMailSearch(client, undefined, 3, route)).toBeUndefined();
  // An older link that holds plain words still searches for them.
  expect(current.read("rent")).toBe("rent");
});

it("saves nothing for an empty search or when nobody is signed in", () => {
  expect(search("owner-1").current.save("")).toBe("");
  const signedOut = search(undefined).current;
  expect(signedOut.save("rent")).toBe("");
  expect(signedOut.accounts("~mail-search-1")).toBeUndefined();
});

it("keeps the latest 128 searches and forgets all of them when the inbox changes", () => {
  const { client, current } = search("owner-1");
  const routes = Array.from({ length: 129 }, (_, index) => current.save(`search ${index}`));
  expect(current.read(routes[0] ?? "")).toBeUndefined();
  expect(current.read(routes[1] ?? "")).toBe("search 1");
  expect(current.accounts(routes[1] ?? "")).toBeUndefined();
  clearInboxSearch(undefined, "owner-1");
  clearInboxSearch(client);
  expect(current.read(routes[128] ?? "")).toBe("search 128");
  clearInboxSearch(client, "owner-1");
  clearInboxSearch(client, "owner-1");
  expect(current.read(routes[128] ?? "")).toBeUndefined();
});
