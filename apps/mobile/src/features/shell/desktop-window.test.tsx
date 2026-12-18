// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("../../navigation/web-host-loader", () => ({
  loadedWebHost: () => null,
  loadWebHost: () => h.load(),
}));

import { DesktopServerSettings, DesktopStartup } from "./desktop-window";

const host = {
  DesktopServerSettings: () => <button type="button">Server settings</button>,
  DesktopStartupHold: ({ children }: PropsWithChildren) => (
    <div data-testid="startup hold">{children}</div>
  ),
};

afterEach(() => {
  cleanup();
  h.load.mockReset();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

it("adds nothing in a browser and never loads the web host for it", () => {
  render(
    <>
      <DesktopServerSettings />
      <DesktopStartup>
        <p>shell</p>
      </DesktopStartup>
    </>,
  );
  expect(screen.getByText("shell")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Server settings" })).toBeNull();
  expect(h.load).not.toHaveBeenCalled();
});

it("shows the Mac app's server settings and holds the shell behind the update gate", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  h.load.mockResolvedValue(host);
  render(
    <>
      <DesktopServerSettings />
      <DesktopStartup>
        <p>shell</p>
      </DesktopStartup>
    </>,
  );
  expect(screen.queryByText("shell")).toBeNull();
  expect(await screen.findByRole("button", { name: "Server settings" })).toBeInTheDocument();
  expect((await screen.findByTestId("startup hold")).textContent).toBe("shell");
});
