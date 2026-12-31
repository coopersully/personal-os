// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answeredBefore, forgetDraft, setupOpened } from "./draft";
import { nameFromEmail, registerProblem, SignUp } from "./sign-up";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  linked: undefined as ((code: string) => void) | undefined,
  document: vi.fn(),
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("expo-linear-gradient", () => ({
  LinearGradient: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./documents", () => ({ openDocument: h.document }));
vi.mock("./invitation", () => ({
  listenForInvitation: (open: (code: string) => void) => {
    h.linked = open;
    return () => {};
  },
}));

const session = {
  invitationDetails: vi.fn(),
  verifyInvitationPhone: vi.fn(),
  register: vi.fn(),
};
const signIn = vi.fn();
const start = (welcome = false) =>
  render(<SignUp session={session} welcome={welcome} onSignIn={signIn} />);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const page = (name: string) => screen.findByRole("heading", { name });
const toAccount = async () => {
  type("Invitation code", "abcd 1234");
  press("Continue");
  await page("What should nohmi call you?");
  type("First name", "Sam");
  press("Continue");
  await page("How do you want to sign in?");
};
const password = "LocalTestOnly123!";
const refuse = (status: number, message = "Refused") =>
  new ApiClientError({ code: "invalid_request", status, message });

beforeEach(() => {
  vi.clearAllMocks();
  forgetDraft();
  setupOpened();
  session.invitationDetails.mockReset().mockResolvedValue({ valid: true });
  session.verifyInvitationPhone.mockReset().mockResolvedValue({ challenge: "first" });
  session.register.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("goes from the welcome page to an account, one question at a time", async () => {
  start(true);
  expect(
    screen.getByRole("heading", { name: "Your mail, tasks, calendar and money, looked after" }),
  ).toBeVisible();
  expect(screen.queryByRole("progressbar")).toBeNull();
  press("Get started");
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  await toAccount();
  // The greeting on the way used the name.
  type("Email", " sam@example.test ");
  type("Password", password);
  press("Create account");
  await waitFor(() => expect(session.register).toHaveBeenCalledOnce());
  expect(session.register).toHaveBeenCalledWith({
    displayName: "Sam",
    email: "sam@example.test",
    inviteCode: "ABCD1234",
    password,
    planningTimezone: expect.any(String),
  });
  // Setup carries the progress on from here.
  expect(answeredBefore()).toBe(3);
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("lets someone who has an account go to sign-in, from either first page", async () => {
  start(true);
  press("I have an account");
  expect(signIn).toHaveBeenCalledOnce();
  cleanup();
  start();
  press("Already have an account? Sign in");
  expect(signIn).toHaveBeenCalledTimes(2);
});

it("goes back without losing what was typed", async () => {
  start(true);
  press("Get started");
  await toAccount();
  type("Email", "sam@example.test");
  press("Back");
  expect(screen.getByLabelText("First name")).toHaveValue("Sam");
  expect(screen.getByText("Morning, Sam.")).toBeVisible();
  press("Back");
  expect(screen.getByLabelText("Invitation code")).toHaveValue("ABCD1234");
  press("Back");
  expect(screen.getByRole("button", { name: "Get started" })).toBeVisible();
});

it("skips the name and greets by the email instead", async () => {
  start();
  type("Invitation code", "ABCD1234");
  press("Continue");
  await page("What should nohmi call you?");
  press("Skip");
  type("Email", "robin.lee@example.test");
  type("Password", password);
  press("Create account");
  await waitFor(() =>
    expect(session.register).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: "Robin" }),
    ),
  );
  expect(nameFromEmail("123@example.test")).toBe("Friend");
});

it("says what is wrong with an invitation under it, and a lost connection above the button", async () => {
  start();
  type("Invitation code", "ABC");
  press("Continue");
  expect(screen.getByText("Enter all eight characters from your invitation.")).toBeVisible();
  expect(session.invitationDetails).not.toHaveBeenCalled();
  session.invitationDetails.mockResolvedValueOnce({ valid: false });
  type("Invitation code", "ABCD1234");
  press("Continue");
  expect(await screen.findByText("This invitation is invalid or expired.")).toBeVisible();
  session.invitationDetails.mockRejectedValueOnce(new TypeError("offline"));
  press("Continue");
  expect(await screen.findByText(/Couldn’t check your invitation/)).toBeVisible();
});

it("opens an emailed link's code by itself", async () => {
  start();
  h.linked?.("WXYZ6789");
  await page("What should nohmi call you?");
  expect(session.invitationDetails).toHaveBeenCalledExactlyOnceWith("WXYZ6789");
});

it("checks the email and password before it sends anything", async () => {
  start();
  await toAccount();
  press("Create account");
  expect(screen.getByLabelText("Email")).toHaveFocus();
  expect(screen.getByText("Enter an email address in the format name@example.com.")).toBeVisible();
  type("Email", "sam@example.test");
  press("Create account");
  expect(screen.getByLabelText("Password")).toHaveFocus();
  press("Show password");
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
  expect(session.register).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Terms of use" }));
  expect(h.document).toHaveBeenCalledWith("terms");
});

it("puts a taken email under the email, and stays out of setup", async () => {
  session.register.mockRejectedValueOnce(refuse(409, "Email exists"));
  start();
  await toAccount();
  type("Email", "sam@example.test");
  type("Password", password);
  press("Create account");
  const taken = "An account already uses this email. Sign in instead.";
  expect(await screen.findByText(taken)).toBeVisible();
  expect(answeredBefore()).toBe(0);
  type("Email", "sam+new@example.test");
  expect(screen.queryByText(taken)).toBeNull();
});

it("keeps everything typed when the server can't be reached", async () => {
  session.register.mockRejectedValueOnce(new TypeError("offline"));
  start();
  await toAccount();
  type("Email", "sam@example.test");
  type("Password", password);
  press("Create account");
  expect(await screen.findByText(/Couldn’t create your account/)).toBeVisible();
  expect(screen.getByLabelText("Email")).toHaveValue("sam@example.test");
  expect(screen.getByLabelText("Password")).toHaveValue(password);
});

it("names a refusal it can explain and stays general about the rest", () => {
  expect(registerProblem(refuse(429))).toMatch(/Too many attempts/);
  expect(registerProblem(refuse(400))).toMatch(/invitation and details/);
  expect(registerProblem(refuse(500))).toMatch(/connection/);
  expect(registerProblem(refuse(409, "This phone is already in use."))).toMatchObject({
    step: "proof",
  });
});

describe("an invitation for someone from the waitlist", () => {
  const waitlist = { email: "invitee@example.test", displayName: "Alex Rivera" };
  beforeEach(() => session.invitationDetails.mockResolvedValue({ valid: true, waitlist }));
  const toProof = async () => {
    start();
    type("Invitation code", "ABCD1234");
    press("Continue");
    await page("Is this you, Alex?");
  };
  const toCode = async () => {
    await toProof();
    type("Phone number", "+1 202 555 0123");
    press("Text me a code");
    await screen.findByLabelText("Code");
  };

  it("proves the phone, then fills in the email it was sent to", async () => {
    await toCode();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    type("Code", "12 34-56");
    press("Continue");
    // Back from the account goes to the phone for someone who was never asked their name.
    press("Back");
    expect(screen.getByLabelText("Code")).toHaveValue("123456");
    press("Continue");
    expect(screen.getByLabelText("Email")).toHaveValue(waitlist.email);
    expect(screen.getByLabelText("Email")).toBeDisabled();
    type("Password", password);
    press("Create account");
    await waitFor(() =>
      expect(session.register).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: waitlist.displayName,
          email: waitlist.email,
          phoneChallenge: "first",
          phoneCode: "123456",
        }),
      ),
    );
  });

  it("goes back to the phone page when that is what the server refused", async () => {
    session.register.mockRejectedValueOnce(
      refuse(400, "Check the verification code and try again."),
    );
    await toCode();
    type("Code", "123456");
    press("Continue");
    type("Password", password);
    press("Create account");
    await page("Is this you, Alex?");
    expect(
      screen.getByText("That code didn’t match. Check the code from your text message."),
    ).toBeVisible();
    type("Code", "654321");
    expect(screen.queryByText(/That code didn’t match/)).toBeNull();
  });

  it("explains a number it can't text, and drops the code when the number changes", async () => {
    await toProof();
    type("Phone number", "12");
    press("Text me a code");
    expect(session.verifyInvitationPhone).not.toHaveBeenCalled();
    session.verifyInvitationPhone.mockRejectedValueOnce(refuse(429));
    type("Phone number", "+1 202 555 0123");
    press("Text me a code");
    expect(await screen.findByText(/Try again in 15 minutes/)).toBeVisible();
    for (const [error, words] of [
      [refuse(503), /unavailable right now/],
      [refuse(400), /Check your invitation and phone number/],
      [new TypeError("offline"), /Check your connection/],
    ] as const) {
      session.verifyInvitationPhone.mockRejectedValueOnce(error);
      press("Text me a code");
      expect(await screen.findByText(words)).toBeVisible();
    }
    press("Text me a code");
    await screen.findByLabelText("Code");
    type("Phone number", "+1 202 555 0199");
    expect(screen.queryByLabelText("Code")).toBeNull();
    press("Back");
    expect(screen.getByLabelText("Invitation code")).toBeVisible();
  });
});
