// @vitest-environment jsdom
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { DecisionsPage } from "../../features/decisions/decisions-page";
import { RefreshClient } from "../page-refresh";
import { DetailsBody } from "./details-body";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({ platform: { OS: "ios" } }));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    Platform: h.platform,
    ScrollView: ({
      children,
      refreshControl,
    }: {
      children: ReactNode;
      refreshControl: ReactNode;
    }) => (
      <section aria-label="Scroll">
        {refreshControl}
        {children}
      </section>
    ),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("../../navigation/workspace-motion", () => ({
  useWorkspaceMotion: () => null,
  regionMotion: vi.fn(),
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));

afterEach(() => {
  cleanup();
  h.platform.OS = "ios";
});

async function client(key: string) {
  const queries = new QueryClient();
  const read = vi.fn(async () => "saved");
  new QueryObserver(queries, { queryKey: [key], queryFn: read }).subscribe(() => {});
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  await waitFor(() => expect(queries.getQueryData([key])).toBe("saved"));
  return { queries, read };
}

it("rereads a settings page's records on a pull", async () => {
  const { queries, read } = await client("settings");
  render(
    <RefreshClient.Provider value={queries}>
      <DetailsBody refreshScope={["settings"]}>Devices</DetailsBody>
    </RefreshClient.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(screen.getByText("Devices")).toBeVisible();
});

it("scrolls and refreshes a decisions page, on iPhone and in the browser", async () => {
  const { queries, read } = await client("decisions");
  render(
    <RefreshClient.Provider value={queries}>
      <DecisionsPage workspace="tasks">Cards</DecisionsPage>
    </RefreshClient.Provider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  cleanup();
  h.platform.OS = "web";
  // The browser's shell neither pads nor scrolls a page.
  render(
    <RefreshClient.Provider value={queries}>
      <DecisionsPage workspace="tasks">Cards</DecisionsPage>
    </RefreshClient.Provider>,
  );
  expect(within(screen.getByRole("region", { name: "Scroll" })).getByText("Cards")).toBeVisible();
});
