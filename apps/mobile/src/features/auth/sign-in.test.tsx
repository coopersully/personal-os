// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SignIn from "../../app/sign-in";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Keyboard: { dismiss: vi.fn() },
}));
vi.mock("react-native-reanimated", async () => ({
  default: { View: (await import("../../../test/native")).View },
  useAnimatedStyle: () => ({}),
  withTiming: (v: unknown) => v,
}));
vi.mock("../../components/glass-surface", async () => ({
  GlassSurface: (await import("../../../test/native")).View,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
const h = vi.hoisted(() => ({
  login: vi.fn(),
  register: vi.fn(),
  validateInvitation: vi.fn(),
  recover: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(() => "sign-in"),
  dismiss: vi.fn(),
}));
vi.mock("./welcome-reveal", () => ({
  WelcomeReveal: ({
    children,
    actions,
  }: import("react").PropsWithChildren<{ actions: import("react").ReactNode }>) => (
    <>
      {children}
      {actions}
    </>
  ),
}));
vi.mock("./context", () => ({ useOptionalAuth: () => null, useAuth: () => ({ session: h }) }));
vi.mock("../../components/action-toast", () => import("../../../test/action-toast"));
vi.mock("sonner-native", () => ({ toast: h }));
beforeEach(() => {
  vi.clearAllMocks();
  h.login.mockReset().mockResolvedValue(undefined);
  h.recover.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);
const credentials = () => {
  fireEvent.change(screen.getByLabelText("Email"), {
    target: { value: "  person@example.test  " },
  });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "private-password" } });
};
it("validates locally through Sonner without making a login request", () => {
  render(<SignIn />);
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(h.error).toHaveBeenCalledWith("Enter your email and password.");
  expect(h.login).not.toHaveBeenCalled();
  expect(screen.queryByText("Enter your email and password.")).not.toBeInTheDocument();
});
it("signs in with a trimmed email, locks inputs while waiting and clears the password", async () => {
  let finish!: () => void;
  h.login.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  render(<SignIn />);
  credentials();
  fireEvent.keyDown(screen.getByLabelText("Password"), { key: "Enter" });
  expect(h.login).toHaveBeenCalledExactlyOnceWith({
    email: "person@example.test",
    password: "private-password",
  });
  expect(screen.getByLabelText("Email")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Forgot password?" })).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText("Password"), { key: "Enter" });
  expect(h.login).toHaveBeenCalledOnce();
  await act(async () => finish());
  expect(screen.getByLabelText("Password")).toHaveValue("");
  expect(h.dismiss).toHaveBeenCalledWith("sign-in");
});
it.each([
  [401, "Email or password is incorrect."],
  [429, "Too many attempts. Please try again later."],
  [500, "Couldn’t sign in. Check your connection and try again."],
])("reports a %i login failure and leaves credentials available for correction", async (status, message) => {
  h.login.mockRejectedValue(
    new ApiClientError({ status, code: "ERROR", message: "provider detail" }),
  );
  render(<SignIn />);
  credentials();
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(h.error).toHaveBeenCalledWith(message, { id: "sign-in" }));
  expect(screen.getByLabelText("Password")).toHaveValue("private-password");
  expect(screen.queryByText(message)).not.toBeInTheDocument();
});
it("recovers with email alone and gives an enumeration-safe confirmation", async () => {
  render(<SignIn />);
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: " person@example.test " } });
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "If an account exists, a recovery email is on its way.",
      { id: "sign-in" },
    ),
  );
  expect(h.recover).toHaveBeenCalledExactlyOnceWith("person@example.test");
  expect(h.login).not.toHaveBeenCalled();
});
it("reports recovery transport failures in the same toast", async () => {
  h.recover.mockRejectedValue(new Error("offline"));
  render(<SignIn />);
  credentials();
  fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t send the recovery email. Please try again.", {
      id: "sign-in",
    }),
  );
  expect(h.success).not.toHaveBeenCalled();
});

it("switches modes, retains the email, and submits a validated invitation registration", async () => {
  render(<SignIn />);
  credentials();
  fireEvent.click(screen.getByRole("button", { name: "Create an account" }));
  expect(screen.queryByLabelText("Password")).toBeNull();
  expect(screen.queryByLabelText("Email")).toBeNull();
  fireEvent.change(screen.getByLabelText("Invitation code"), { target: { value: "abcd-2345" } });
  h.validateInvitation.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("This invitation is invalid or expired.", {
      id: "sign-in",
    }),
  );
  expect(screen.queryByLabelText("Name")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: "Sam" } });
  expect(h.validateInvitation).toHaveBeenCalledWith("ABCD2345");
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute("type", "text");
  fireEvent.click(screen.getByRole("button", { name: "Hide confirm password" }));
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "example2" } });
  expect(screen.getByText("1 of 4")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "different" } });
  expect(screen.getByText("Passwords don’t match")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Example-pass12" } });
  expect(screen.queryByLabelText("Invitation code")).toBeNull();
  expect(screen.getByText("4 of 4")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create account" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(h.register).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "Example-pass12" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await waitFor(() =>
    expect(h.register).toHaveBeenCalledWith({
      displayName: "Sam",
      email: "person@example.test",
      password: "Example-pass12",
      inviteCode: "ABCD2345",
      planningTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.queryByLabelText("Name")).toBeNull();
});
