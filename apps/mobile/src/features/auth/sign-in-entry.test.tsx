// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SignInEntry from "./sign-in-entry.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ session: {} }));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./context", () => ({ useAuth: () => ({ session: h.session }) }));
vi.mock("./sign-in", () => ({ SignIn: () => <h1>Sign in</h1> }));
vi.mock("../onboarding/sign-up", () => ({
  SignUp: ({
    session,
    welcome,
    onSignIn,
  }: {
    session: object;
    welcome: boolean;
    onSignIn: () => void;
  }) => (
    <button type="button" onClick={onSignIn}>
      {session === h.session && welcome ? "I have an account" : "Not the phone's own"}
    </button>
  ),
}));
afterEach(cleanup);

it("opens on the welcome page, goes on to sign-in, and Back returns", () => {
  render(<SignInEntry />);
  fireEvent.click(screen.getByRole("button", { name: "I have an account" }));
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByRole("button", { name: "I have an account" })).toBeVisible();
});
