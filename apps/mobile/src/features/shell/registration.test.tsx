// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./browser-session";
import { RegisterScreen } from "./registration";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  validateInvitation: vi.fn(),
  register: vi.fn(),
  toast: {
    loading: vi.fn(() => "create"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-router", () => ({ router: { replace: vi.fn() } }));
vi.mock("../auth/sign-in", () => ({ SignIn: () => null }));
vi.mock("./navigate", () => ({ shellNavigate: h.navigate }));
vi.mock("./desktop-host", () => ({ isDesktopHost: () => false }));

const session = {
  validateInvitation: h.validateInvitation,
  register: h.register,
} as unknown as BrowserSession;
const enter = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const complete = () => {
  enter("Invitation code", "ABCD1234");
  enter("Name", "Sam Rivera");
  enter("Email", "sam@example.test");
  enter("Password", "N3w-password!");
  enter("Confirm password", "N3w-password!");
};

beforeEach(() => {
  vi.clearAllMocks();
  h.validateInvitation.mockReset().mockResolvedValue(true);
  h.register.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("creates nothing when the person leaves while the invitation is still being checked", async () => {
  let answer: (valid: boolean) => void = () => {};
  h.validateInvitation.mockReturnValue(
    new Promise<boolean>((resolve) => {
      answer = resolve;
    }),
  );
  const view = render(<RegisterScreen session={session} />);
  complete();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(h.toast.loading).toHaveBeenCalledWith("Creating your account…");
  fireEvent.click(screen.getByRole("link", { name: "Already have an account? Sign in" }));
  expect(h.navigate).toHaveBeenCalledWith("/login");
  // The shell shows sign-in, so registration unmounts before the check answers.
  view.unmount();
  await act(async () => answer(true));
  expect(h.register).not.toHaveBeenCalled();
  expect(h.toast.dismiss).toHaveBeenCalledWith("create");
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("shows a taken email beside the field and clears it when the email changes", async () => {
  h.register.mockRejectedValue(
    new ApiClientError({ code: "conflict", status: 409, message: "Email exists" }),
  );
  render(<RegisterScreen session={session} />);
  complete();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  const taken = "An account already uses this email. Sign in instead.";
  expect(await screen.findByText(taken)).toBeVisible();
  expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(taken);
  // The action's result is still the Sonner toast.
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t create your account", {
    id: "create",
    description: taken,
  });
  enter("Email", "sam+new@example.test");
  expect(screen.queryByText(taken)).toBeNull();
});

it("checks the name against the registration contract before sending anything", () => {
  render(<RegisterScreen session={session} />);
  complete();
  enter("Name", "x".repeat(81));
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByText("Use 80 characters or fewer.")).toBeVisible();
  expect(screen.getByLabelText("Name")).toHaveFocus();
  expect(h.validateInvitation).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
});

it("registers once the invitation is confirmed, with one toast", async () => {
  render(<RegisterScreen session={session} />);
  complete();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await waitFor(() =>
    expect(h.register).toHaveBeenCalledWith(
      expect.objectContaining({ inviteCode: "ABCD1234", email: "sam@example.test" }),
    ),
  );
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("create"));
  expect(h.toast.error).not.toHaveBeenCalled();
});
