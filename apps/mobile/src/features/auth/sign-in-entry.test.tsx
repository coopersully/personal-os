// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SignInEntry from "./sign-in-entry.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const store = vi.hoisted(() => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));
const feedback = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("expo-secure-store", () => store);
vi.mock("../../components/action-toast", () => ({ actionToast: () => feedback }));
vi.mock("./sign-in", () => ({ SignIn: () => <h1>Sign in</h1> }));
vi.mock("./workspace-tour-screen", () => ({
  WorkspaceTourScreen: ({ onFinish }: { onFinish: () => void }) => (
    <button type="button" onClick={onFinish}>
      Skip tour
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
it("opens sign-in after the first tour and remembers the visit", async () => {
  store.getItemAsync.mockResolvedValue(null);
  store.setItemAsync.mockResolvedValue(undefined);
  render(<SignInEntry />);
  fireEvent.click(await screen.findByRole("button", { name: "Skip tour" }));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  expect(store.setItemAsync).toHaveBeenCalledWith("personal-os.mobile.workspace-tour.v1", "seen");
});
it.each(["seen", "unavailable"])("keeps sign-in available when storage is %s", async (state) => {
  if (state === "seen") store.getItemAsync.mockResolvedValue("seen");
  else store.getItemAsync.mockRejectedValue(new Error("Unavailable"));
  render(<SignInEntry />);
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeTruthy();
});

it("reports when the tour cannot be remembered without blocking sign-in", async () => {
  store.getItemAsync.mockResolvedValue(null);
  store.setItemAsync.mockRejectedValue(new Error("Keychain unavailable"));
  render(<SignInEntry />);
  fireEvent.click(await screen.findByRole("button", { name: "Skip tour" }));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy();
  await waitFor(() =>
    expect(feedback.error).toHaveBeenCalledWith(
      "The introduction may appear again the next time you open nohmi.",
    ),
  );
  expect(screen.queryByText(/couldn’t save|may appear again/i)).toBeNull();
});
