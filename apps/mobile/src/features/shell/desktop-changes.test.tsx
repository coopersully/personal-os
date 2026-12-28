// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ changed: undefined as undefined | (() => void) }));
vi.mock("../../navigation/web-host-loader", () => ({
  loadedWebHost: () => null,
  loadWebHost: async () => null,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, handler: () => void) => {
    if (name === "desktop-material-changed") h.changed = handler;
    return () => {};
  },
}));

import { DesktopChanges } from "./desktop-window";

afterEach(() => {
  cleanup();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

it("re-reads the open page when the Mac app completes a task outside the main window", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  let open = ["Pay rent", "Call the plumber"];
  const Tasks = () => {
    const { data } = useQuery({ queryKey: ["tasks"], queryFn: async () => open });
    return <p>{data?.join(", ")}</p>;
  };
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })}
    >
      <DesktopChanges />
      <Tasks />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Pay rent, Call the plumber")).toBeInTheDocument();
  await vi.waitFor(() => expect(h.changed).toBeDefined());
  open = ["Call the plumber"];
  act(() => h.changed?.());
  expect(await screen.findByText("Call the plumber")).toBeInTheDocument();
});
