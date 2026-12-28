// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FirstTour as BrowserTour } from "./first-tour";
import { FirstTour, tourDelayMs } from "./first-tour.native";
import { forgetSignIn, noteSignIn } from "./tour-memory";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type ModalProps = { visible: boolean; onShow: () => void };
const h = vi.hoisted(() => ({
  user: { id: "owner" } as { id: string } | null,
  saved: new Map<string, string>(),
  get: vi.fn(),
  set: vi.fn(),
  push: vi.fn(),
  toast: vi.fn(),
  show: undefined as (() => void) | undefined,
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Modal: ({ visible, onShow, children }: PropsWithChildren<ModalProps>) => {
    h.show = onShow;
    return visible ? <div role="dialog">{children}</div> : null;
  },
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("expo-secure-store", () => ({ getItemAsync: h.get, setItemAsync: h.set }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("./context", () => ({ useAuth: () => ({ state: { user: h.user } }) }));
vi.mock("./picture-tour", () => ({
  PictureTour: ({ onFinish }: { onFinish: () => void }) => (
    <button type="button" onClick={onFinish}>
      Close tour
    </button>
  ),
}));
const key = "personal-os.mobile.workspace-tour.v2.owner";
const earlier = "personal-os.mobile.workspace-tour.v1";
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.user = { id: "owner" };
  h.saved.clear();
  h.get.mockImplementation(async (name: string) => h.saved.get(name) ?? null);
  h.set.mockImplementation(async (name: string, value: string) => void h.saved.set(name, value));
  forgetSignIn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const wait = () => act(() => vi.advanceTimersByTimeAsync(tourDelayMs));
const launch = async (ready = true) => {
  cleanup();
  const view = render(<FirstTour ready={ready} />);
  await wait();
  return view;
};
const quiet = () => {
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(h.toast).not.toHaveBeenCalled();
};

it("opens once for someone who just signed in, and never again", async () => {
  noteSignIn();
  await launch();
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(h.saved.get(key)).toBe("due");
  h.show?.();
  expect(h.saved.get(key)).toBe("seen");
  fireEvent.click(screen.getByRole("button", { name: "Close tour" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await launch();
  quiet();
});

it("waits for a main page, and leaves when a link opens another one", async () => {
  noteSignIn();
  const view = await launch(false);
  quiet();
  view.rerender(<FirstTour ready />);
  await wait();
  expect(screen.getByRole("dialog")).toBeVisible();
  view.rerender(<FirstTour ready={false} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("still opens at the next launch when nohmi closed before the tour could", async () => {
  h.saved.set(key, "due");
  await launch();
  expect(screen.getByRole("dialog")).toBeVisible();
});

it.each(["a saved session", "a new sign-in on a phone that had the earlier tour"])(
  "offers it in one notice, once, after %s",
  async (how) => {
    if (how !== "a saved session") {
      noteSignIn();
      h.saved.set(earlier, "seen");
    }
    await launch();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(h.toast).toHaveBeenCalledExactlyOnceWith(
      "Take the new tour",
      expect.objectContaining({ description: "Each workspace now has its own drawing." }),
    );
    expect(screen.queryByText("Take the new tour")).not.toBeInTheDocument();
    h.toast.mock.calls[0]?.[1].action.onClick();
    expect(h.push).toHaveBeenCalledWith("/settings/workspace-tour");
    h.toast.mockClear();
    await launch();
    quiet();
  },
);

it("shows nothing when storage fails or nobody is signed in", async () => {
  noteSignIn();
  h.get.mockRejectedValue(new Error("Keychain unavailable"));
  await launch();
  quiet();
  h.get.mockImplementation(async (name: string) => h.saved.get(name) ?? null);
  h.set.mockRejectedValue(new Error("Keychain unavailable"));
  await launch();
  quiet();
  // Nor the notice, which could otherwise return at every launch.
  forgetSignIn();
  await launch();
  quiet();
  h.user = null;
  await launch();
  quiet();
});

it("drops an answer that arrives after the page was left", async () => {
  let answer = (_: string) => {};
  h.get.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const read = await launch();
  read.unmount();
  await act(async () => answer(""));
  expect(h.set).not.toHaveBeenCalled();
  let saved = () => {};
  h.set.mockReturnValueOnce(new Promise<void>((resolve) => (saved = resolve)));
  const write = await launch();
  write.rerender(<FirstTour ready={false} />);
  await act(async () => saved());
  quiet();
});

it("notes a new person at sign-in, so closing nohmi during permissions keeps the tour", async () => {
  noteSignIn();
  await launch(false);
  expect(h.saved.get(key)).toBe("due");
  // The next launch restores the session.
  forgetSignIn();
  await launch();
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(h.toast).not.toHaveBeenCalled();
});

it("stays due when iOS never showed it, and shows once a run when saving fails", async () => {
  h.saved.set(key, "due");
  const view = await launch();
  view.rerender(<FirstTour ready={false} />);
  expect(h.saved.get(key)).toBe("due");
  view.rerender(<FirstTour ready />);
  await wait();
  expect(screen.getByRole("dialog")).toBeVisible();
  h.set.mockRejectedValue(new Error("Keychain unavailable"));
  h.show?.();
  fireEvent.click(screen.getByRole("button", { name: "Close tour" }));
  view.rerender(<FirstTour ready={false} />);
  view.rerender(<FirstTour ready />);
  await wait();
  quiet();
});

it("never opens by itself in a browser", () => {
  expect(render(<BrowserTour ready />).container).toBeEmptyDOMElement();
});
