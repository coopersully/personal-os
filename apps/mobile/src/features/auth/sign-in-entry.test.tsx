// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import SignInEntry from "./sign-in-entry.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  noteSignIn: vi.fn(),
  openURL: vi.fn(async (_url: string) => true),
  error: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./origin", () => ({ mobileAppOrigin: "https://app.example.test" }));
vi.mock("./sign-in", () => ({ SignIn: () => <h1>Sign in</h1> }));
vi.mock("./tour-memory", () => ({ noteSignIn: h.noteSignIn }));
afterEach(cleanup);

it("welcomes first, then opens sign-in, and Back returns", () => {
  render(<SignInEntry />);
  expect(
    screen.getByRole("heading", { name: "Your mail, tasks, calendar and money, looked after" }),
  ).toBeVisible();
  expect(h.noteSignIn).toHaveBeenCalledOnce();
  // Only a way in that works is offered.
  expect(screen.queryByText(/Apple/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign in with email" }));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByRole("button", { name: "Sign in with email" })).toBeVisible();
});

it("redeems an invitation on the web, and says so when that can't open", async () => {
  render(<SignInEntry />);
  const invite = screen.getByRole("link", { name: "Have an invite code?" });
  fireEvent.click(invite);
  expect(h.openURL).toHaveBeenCalledWith("https://app.example.test/signup");
  h.openURL.mockRejectedValueOnce(new Error("no browser"));
  fireEvent.click(invite);
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t open the invitation page."));
});
