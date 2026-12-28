// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserSession } from "./browser-session";
import { RegisterScreen } from "./registration";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  invitationDetails: vi.fn(),
  verifyInvitationPhone: vi.fn(),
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
  invitationDetails: h.invitationDetails,
  verifyInvitationPhone: h.verifyInvitationPhone,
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
  h.invitationDetails.mockReset().mockResolvedValue({ valid: true });
  h.verifyInvitationPhone.mockReset();
  h.register.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("creates nothing when the person leaves while the invitation is still being checked", async () => {
  let answer: (details: { valid: boolean }) => void = () => {};
  h.invitationDetails.mockReturnValue(
    new Promise<{ valid: boolean }>((resolve) => {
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
  await act(async () => answer({ valid: true }));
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
  expect(h.invitationDetails).not.toHaveBeenCalled();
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

describe("an invitation emailed to someone from the waitlist", () => {
  const waitlist = { email: "invitee@example.test", displayName: "Alex Rivera" };
  const boot = window as Window & { nohmiSignupCode?: string };
  const refuse = (status: number, message: string) =>
    new ApiClientError({ code: status === 409 ? "conflict" : "invalid_request", status, message });
  const create = () => fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  /** Opens the emailed link, fills in both passwords, and texts a code to `phone`. */
  const openWithCode = async (phone: string) => {
    boot.nohmiSignupCode = "ABCD2345";
    render(<RegisterScreen session={session} />);
    await screen.findByDisplayValue(waitlist.displayName);
    enter("Password", "N3w-password!");
    enter("Confirm password", "N3w-password!");
    enter("Phone number", phone);
    fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
    await screen.findByLabelText("Verification code");
  };

  beforeEach(() => {
    h.invitationDetails.mockResolvedValue({ valid: true, waitlist });
    h.verifyInvitationPhone
      .mockResolvedValueOnce({ challenge: "first" })
      .mockResolvedValueOnce({ challenge: "second" });
  });
  afterEach(() => {
    delete boot.nohmiSignupCode;
    window.history.replaceState(null, "", "/");
  });

  it("opens with its code, name and email, and asks for a phone number before it is used", async () => {
    boot.nohmiSignupCode = "ABCD2345";
    render(<RegisterScreen session={session} />);
    expect(await screen.findByDisplayValue("Alex Rivera")).toBeDisabled();
    expect(boot).not.toHaveProperty("nohmiSignupCode");
    expect(screen.getByLabelText("Invitation code")).toHaveValue("ABCD2345");
    expect(screen.getByLabelText("Email")).toHaveValue("invitee@example.test");
    expect(h.invitationDetails).toHaveBeenCalledExactlyOnceWith("ABCD2345");
    enter("Password", "N3w-password!");
    enter("Confirm password", "N3w-password!");
    create();
    expect(screen.getByLabelText("Phone number")).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
    expect(h.verifyInvitationPhone).not.toHaveBeenCalled();
    expect(h.register).not.toHaveBeenCalled();
  });

  it("creates the account with the newest phone code", async () => {
    await openWithCode("(202) 555-0123");
    expect(h.verifyInvitationPhone).toHaveBeenLastCalledWith("ABCD2345", "+12025550123");
    // A different number needs its own code.
    enter("Phone number", "(202) 555-0199");
    expect(screen.queryByLabelText("Verification code")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
    await screen.findByLabelText("Verification code");
    create();
    expect(screen.getByLabelText("Verification code")).toHaveFocus();
    expect(h.register).not.toHaveBeenCalled();
    enter("Verification code", "123456");
    create();
    await waitFor(() =>
      expect(h.register).toHaveBeenCalledExactlyOnceWith({
        ...waitlist,
        inviteCode: "ABCD2345",
        password: "N3w-password!",
        phoneChallenge: "second",
        phoneCode: "123456",
        planningTimezone: expect.any(String),
      }),
    );
    expect(h.toast.error).not.toHaveBeenCalled();
  });

  it.each([
    [
      refuse(409, "This phone is already in use."),
      "Phone number",
      "Another account uses this phone number. Enter a different number.",
    ],
    [
      refuse(400, "Check the verification code and try again."),
      "Verification code",
      "That code didn’t match. Check the code from your text message.",
    ],
    [
      refuse(400, "Request a new phone verification code."),
      "Verification code",
      "This code can no longer be used. Select Send another code.",
    ],
  ])("says what to correct beside its field: %s", async (error, field, message) => {
    h.register.mockRejectedValue(error);
    await openWithCode("(202) 555-0123");
    enter("Verification code", "123456");
    create();
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByLabelText(field)).toHaveAccessibleDescription(message);
    expect(screen.getByLabelText("Email")).not.toHaveAccessibleDescription();
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t create your account", {
      id: "create",
      description: message,
    });
  });

  it("asks for a phone code when the emailed code is typed instead of opened", async () => {
    render(<RegisterScreen session={session} />);
    complete();
    create();
    expect(await screen.findByLabelText("Phone number")).toBeVisible();
    expect(screen.getByLabelText("Email")).toHaveValue("invitee@example.test");
    expect(h.register).not.toHaveBeenCalled();
    expect(h.toast.dismiss).toHaveBeenCalledWith("create");
  });

  it("says why a phone code could not be sent", async () => {
    h.verifyInvitationPhone.mockReset().mockRejectedValue(refuse(429, "Too many requests"));
    boot.nohmiSignupCode = "ABCD2345";
    render(<RegisterScreen session={session} />);
    await screen.findByDisplayValue(waitlist.displayName);
    enter("Phone number", "(202) 555-0123");
    fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith("Couldn’t send a verification code", {
        id: "create",
        description: "Too many codes were requested. Try again in 15 minutes.",
      }),
    );
    expect(screen.queryByLabelText("Verification code")).toBeNull();
  });
});

it.each([
  [429, "Too many attempts. Please try again later."],
  [400, "Check your invitation and details, then try again."],
  [500, "Check your connection and try again."],
])("says what to do when creating the account fails with %s", async (status, description) => {
  h.register.mockRejectedValue(
    new ApiClientError({ code: "invalid_request", status, message: "No" }),
  );
  render(<RegisterScreen session={session} />);
  complete();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t create your account", {
      id: "create",
      description,
    }),
  );
});

it("checks the invitation when its field is left, and again only after a failed check", async () => {
  h.invitationDetails.mockRejectedValueOnce(new Error("offline"));
  render(<RegisterScreen session={session} />);
  const field = screen.getByLabelText("Invitation code");
  fireEvent.blur(field);
  expect(screen.getByText("Enter all eight characters from your invitation.")).toBeVisible();
  expect(h.invitationDetails).not.toHaveBeenCalled();
  enter("Invitation code", "abcd 1234");
  fireEvent.blur(field);
  expect(await screen.findByText("Couldn’t check this invitation. Try again.")).toBeVisible();
  h.invitationDetails.mockResolvedValue({ valid: false });
  fireEvent.blur(field);
  expect(await screen.findByText("This invitation is invalid or expired.")).toBeVisible();
  fireEvent.blur(field);
  expect(h.invitationDetails).toHaveBeenCalledTimes(2);
  complete();
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(h.register).not.toHaveBeenCalled();
});

it("names every missing detail beside its field and starts with the first", () => {
  render(<RegisterScreen session={session} />);
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect(screen.getByLabelText("Invitation code")).toHaveFocus();
  for (const message of [
    "Enter your name.",
    "Enter an email address in the format name@example.com.",
    "Passwords must match.",
  ])
    expect(screen.getByText(message)).toBeVisible();
});

it.each([
  [503, "Phone verification is unavailable right now. Try again later."],
  [400, "Check your invitation and phone number, then try again."],
  [500, "Check your connection and try again."],
])("explains a verification code that failed with %s", async (status, description) => {
  h.invitationDetails.mockResolvedValue({
    valid: true,
    waitlist: { email: "invitee@example.test", displayName: "Alex Rivera" },
  });
  h.verifyInvitationPhone.mockRejectedValue(
    new ApiClientError({ code: "invalid_request", status, message: "No" }),
  );
  render(<RegisterScreen session={session} />);
  enter("Invitation code", "ABCD2345");
  fireEvent.blur(screen.getByLabelText("Invitation code"));
  await screen.findByLabelText("Phone number");
  enter("Phone number", "12");
  fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
  expect(h.verifyInvitationPhone).not.toHaveBeenCalled();
  enter("Phone number", "(202) 555-0123");
  fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t send a verification code", {
      id: "create",
      description,
    }),
  );
});
