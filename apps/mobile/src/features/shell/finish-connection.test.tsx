// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectionSignedOutScreen, FinishConnectionScreen } from "./finish-connection";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  assign: vi.fn(),
  finishConnection: vi.fn(),
  navigate: vi.fn(),
  push: vi.fn(),
}));
vi.mock("react-native", async () => await import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/header-circle", () => ({
  HeaderCircle: () => null,
  headerTone: vi.fn(),
}));
vi.mock("./navigate", () => ({ shellNavigate: h.navigate }));
vi.mock("../auth/context", () => {
  const session = { api: () => ({ finishConnection: h.finishConnection }) };
  return { useAuth: () => ({ session }) };
});

const search = "?provider=google&state=oauth_a&code=a-code";
const location = window.location;
const onDevice = (userAgent: string) =>
  vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue(userAgent);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
beforeEach(() => {
  vi.clearAllMocks();
  onDevice("X11; Linux");
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...location, assign: h.assign },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, "location", { configurable: true, value: location });
});

it("finishes for the signed-in person and opens the page that shows how it went", async () => {
  h.finishConnection.mockResolvedValue("/setup?connection_attempt=a");
  render(<FinishConnectionScreen search={search} />);
  await waitFor(() =>
    expect(h.navigate).toHaveBeenCalledWith("/setup?connection_attempt=a", { replace: true }),
  );
  expect(h.finishConnection).toHaveBeenCalledExactlyOnceWith({
    provider: "google",
    state: "oauth_a",
    code: "a-code",
  });
});

it("leaves someone where they went if they moved on before it finished", async () => {
  let done = (_value: string) => {};
  h.finishConnection.mockReturnValueOnce(
    new Promise<string>((resolve) => {
      done = resolve;
    }),
  );
  const { unmount } = render(<FinishConnectionScreen search={search} />);
  unmount();
  await act(async () => done("/setup?connection_attempt=a"));
  expect(h.navigate).not.toHaveBeenCalled();
});

it("asks for a new start when part of the answer is missing", async () => {
  render(<FinishConnectionScreen search="?provider=google" />);
  await waitFor(() =>
    expect(h.navigate).toHaveBeenCalledWith(
      "/settings?section=connections&connection_result=restart_required",
      { replace: true },
    ),
  );
  expect(h.finishConnection).not.toHaveBeenCalled();
});

it("connects nothing for someone who didn't start it, and offers the app that may have", async () => {
  onDevice("iPhone");
  h.finishConnection.mockRejectedValue(
    new ApiClientError({ code: "not_found", message: "Not found", status: 404 }),
  );
  render(<FinishConnectionScreen search={search} />);
  await screen.findByText("This isn’t your connection");
  press("Open nohmi");
  expect(h.assign).toHaveBeenCalledWith(`personal-os://settings/connections/finish${search}`);
  press("Stay here");
  expect(h.navigate).toHaveBeenCalledWith("/", { replace: true });
});

it("tries again after a failure on the way", async () => {
  h.finishConnection.mockRejectedValueOnce(new TypeError("offline"));
  render(<FinishConnectionScreen search={search} />);
  await screen.findByText("Couldn’t finish the connection");
  h.finishConnection.mockResolvedValue("/settings/cloud-storage?connected=a");
  press("Try again");
  await waitFor(() =>
    expect(h.navigate).toHaveBeenCalledWith("/settings/cloud-storage?connected=a", {
      replace: true,
    }),
  );
});

it("sends a signed-out browser back to the app, or through sign-in to this same page", () => {
  onDevice("Macintosh; Intel Mac OS X");
  const { rerender } = render(<ConnectionSignedOutScreen search={search} />);
  screen.getByText("Finish connecting Google");
  press("Open nohmi");
  expect(h.assign.mock.lastCall?.[0]).toMatch(/^nohmi:\/\/open\?path=/);
  press("Sign in here");
  const next = new URLSearchParams(String(h.push.mock.lastCall?.[0]).split("?")[1]).get("next");
  expect(next).toBe(`/settings/connections/finish${search}`);

  onDevice("X11; Linux");
  rerender(<ConnectionSignedOutScreen key="linux" search={search} />);
  screen.getByRole("button", { name: "Sign in" });
  expect(screen.queryByRole("button", { name: "Open nohmi" })).toBeNull();

  rerender(<ConnectionSignedOutScreen key="broken" search="" />);
  screen.getByText("Start the connection again");
});
