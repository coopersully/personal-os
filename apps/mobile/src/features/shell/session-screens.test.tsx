// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./browser-session";
import { ResetPasswordScreen, SessionChecking } from "./session-screens";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
const h = vi.hoisted(() => ({
  replace: vi.fn(),
  resetPassword: vi.fn(),
  toast: {
    loading: vi.fn(() => "reset"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("expo-router", () => ({ router: { replace: h.replace } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../auth/sign-in", () => ({ SignIn: () => null }));
vi.mock("../auth/context", () => ({ useOptionalAuth: () => null }));
vi.mock("./navigate", () => ({ shellNavigate: vi.fn() }));

const session = { resetPassword: h.resetPassword } as unknown as BrowserSession;
const strong = "N3w-password!";
const enter = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  h.resetPassword.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("brands session screens with the nohmi wordmark rather than system text", () => {
  render(<SessionChecking />);
  expect(screen.getByRole("img", { name: "nohmi" })).toBeInTheDocument();
  expect(screen.queryByText("nohmi")).not.toBeInTheDocument();
  cleanup();
  render(<ResetPasswordScreen token="token" session={session} />);
  expect(screen.getByRole("img", { name: "nohmi" })).toBeInTheDocument();
});

it("explains a weak password beside the field instead of in a toast", () => {
  render(<ResetPasswordScreen token="token" session={session} />);
  enter("New password", "short");
  enter("Confirm password", "short");
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
  const password = screen.getByLabelText("New password");
  expect(password).toHaveFocus();
  expect(password).toHaveAccessibleDescription(/^Use between \d+ and \d+ characters\.$/);
  expect(screen.getByText(/^Use between \d+ and \d+ characters\.$/)).toBeInTheDocument();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.resetPassword).not.toHaveBeenCalled();
  // Correcting the field clears its error without another submission.
  enter("New password", strong);
  expect(screen.getByLabelText("New password")).not.toHaveAttribute("aria-description");
  expect(screen.queryByText(/^Use between/)).not.toBeInTheDocument();
});

it("explains mismatched passwords beside the confirmation and clears it once they match", () => {
  render(<ResetPasswordScreen token="token" session={session} />);
  enter("New password", strong);
  enter("Confirm password", `${strong}-typo`);
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
  expect(screen.getByText("Passwords must match.")).toBeInTheDocument();
  expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription(
    "Passwords must match.",
  );
  expect(screen.getByLabelText("Confirm password")).toHaveFocus();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(h.resetPassword).not.toHaveBeenCalled();
  enter("Confirm password", strong);
  expect(screen.queryByText("Passwords must match.")).not.toBeInTheDocument();
});

it("toggles each password field's visibility independently", () => {
  render(<ResetPasswordScreen token="token" session={session} />);
  const [first, second] = screen.getAllByRole("button", { name: "Show password" });
  expect(screen.getByLabelText("New password")).toHaveAttribute("type", "password");
  fireEvent.click(first as HTMLElement);
  expect(screen.getByLabelText("New password")).toHaveAttribute("type", "text");
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute("type", "password");
  expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
  fireEvent.click(second as HTMLElement);
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute("type", "text");
  expect(screen.queryByRole("button", { name: "Show password" })).not.toBeInTheDocument();
});

it("reports the reset request itself through one Sonner toast", async () => {
  let finish!: () => void;
  h.resetPassword.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<ResetPasswordScreen token="token" session={session} />);
  enter("New password", strong);
  enter("Confirm password", strong);
  fireEvent.click(screen.getByLabelText("Disconnect my agents"));
  fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
  expect(h.resetPassword).toHaveBeenCalledExactlyOnceWith("token", strong, true);
  expect(h.toast.loading).toHaveBeenCalledWith("Resetting your password…");
  await act(async () => finish());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Password reset", {
      id: "reset",
      description: "Sign in with your new password.",
    }),
  );
  expect(h.replace).toHaveBeenCalledWith("/login");
  expect(screen.queryByText("Password reset")).not.toBeInTheDocument();
  expect(screen.queryByText("Resetting your password…")).not.toBeInTheDocument();
});
