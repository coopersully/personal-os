// @vitest-environment jsdom
import { QueryClient, QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), startupBlocking: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("./bridge.js", () => ({ isDesktop: () => true }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => <div data-testid="web toaster" /> }));
vi.mock("../../web-root.js", () => ({
  createWebQueryClient: () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
}));
vi.mock("./settings.js", () => ({
  DesktopSettingsPanel: ({ connectionOnly }: { connectionOnly?: boolean }) => {
    useQueryClient();
    return <button type="button">{connectionOnly ? "Server settings" : "All settings"}</button>;
  },
}));

import { DesktopServerSettings, DesktopStartupHold } from "./expo-desktop.js";

beforeEach(() => {
  mocks.startupBlocking = true;
  mocks.invoke.mockReset().mockImplementation(async (command: string) => {
    if (command === "desktop_update_status")
      return {
        installedVersion: "0.1.0",
        availableVersion: null,
        phase: "checking",
        downloadedBytes: 0,
        totalBytes: null,
        checkedAt: null,
        error: null,
        startupBlocking: mocks.startupBlocking,
      };
    if (command === "desktop_update_open") mocks.startupBlocking = false;
  });
});
afterEach(cleanup);

it("embeds the connection-only server settings with their own cache and toaster", () => {
  render(<DesktopServerSettings />);
  expect(screen.getByRole("button", { name: "Server settings" })).toBeInTheDocument();
  expect(screen.getByTestId("web toaster")).toBeInTheDocument();
});

it("holds the shell until startup no longer blocks, then renders it outside the web cache", async () => {
  function Shell() {
    // The shell must not inherit the gate's web cache.
    const inherited = useContext(QueryClientContext) !== undefined;
    return <p>{inherited ? "web cache leaked" : "shell"}</p>;
  }
  render(
    <DesktopStartupHold>
      <Shell />
    </DesktopStartupHold>,
  );
  expect(screen.queryByText("shell")).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Open now" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Open now" }));
  expect(await screen.findByText("shell")).toBeInTheDocument();
  expect(screen.queryByTestId("web toaster")).toBeNull();
});
