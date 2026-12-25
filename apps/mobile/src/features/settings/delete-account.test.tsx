// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DeleteAccountScreen } from "./delete-account";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  allowLeaving: vi.fn(),
  deleteAccount: vi.fn(),
  dismiss: vi.fn(),
  error: vi.fn(),
  loading: vi.fn(() => "delete-toast"),
  accountDeleted: vi.fn(),
  success: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn(), useQueryClient: vi.fn() }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "fixture", email: "fixture@nohmi.test" } },
    session: {
      api: () => ({ deleteAccount: h.deleteAccount }),
      epoch: () => 1,
      accountDeleted: h.accountDeleted,
    },
  }),
}));
vi.unmock("../../components/action-toast");
vi.mock("sonner-native", () => ({
  toast: { dismiss: h.dismiss, error: h.error, loading: h.loading, success: h.success },
}));
vi.mock("expo-router", () => ({ Stack: { Screen: () => null } }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({
  useDirtyDismiss: () => h.allowLeaving,
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/section-content", () => ({
  SectionNote: ({ children }: PropsWithChildren) => <p>{children}</p>,
}));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", async () => {
  const { usePressFeedback } = await import("../../components/feedback-places");
  function Action({
    disabled,
    label,
    onPress,
  }: {
    disabled?: boolean;
    label: string;
    onPress: () => void;
  }) {
    const { press } = usePressFeedback(label);
    return (
      <button type="button" disabled={disabled} onClick={press(onPress)}>
        {label}
      </button>
    );
  }
  return {
    Action,
    Field: ({
      label,
      onChangeText,
      value,
    }: {
      label: string;
      onChangeText: (value: string) => void;
      value: string;
    }) => (
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
    FormBody: ({ children }: PropsWithChildren) => <main>{children}</main>,
    Section: ({ children }: PropsWithChildren) => <section>{children}</section>,
  };
});

const button = () => screen.getByRole<HTMLButtonElement>("button", { name: "Delete account" });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  h.deleteAccount.mockResolvedValue(undefined);
  h.accountDeleted.mockResolvedValue(undefined);
});
afterEach(cleanup);

it("waits for the typed words and the password, then deletes and signs out", async () => {
  render(<DeleteAccountScreen />);
  expect(screen.getByText(/fixture@nohmi\.test is erased/)).toBeTruthy();
  type("Password", "secret");
  type("Type “delete my account”", "delete my");
  expect(button().disabled).toBe(true);
  type("Type “delete my account”", "Delete my account ");
  expect(button().disabled).toBe(false);
  fireEvent.click(button());
  await waitFor(() => expect(h.accountDeleted).toHaveBeenCalledOnce());
  expect(h.deleteAccount).toHaveBeenCalledWith({
    confirmation: "Delete my account ",
    password: "secret",
  });
  expect(h.allowLeaving).toHaveBeenCalledOnce();
  expect(h.success).toHaveBeenCalledWith("Account deleted", expect.anything());
});

it("keeps the person signed in and says why when it was refused", async () => {
  h.deleteAccount.mockRejectedValue(new Error("That password is incorrect."));
  render(<DeleteAccountScreen />);
  type("Password", "wrong");
  type("Type “delete my account”", "delete my account");
  fireEvent.click(button());
  expect(await screen.findByRole("alert")).toHaveTextContent("That password is incorrect.");
  expect(h.error).not.toHaveBeenCalled();
  expect(h.accountDeleted).not.toHaveBeenCalled();
});

it("says the account is gone when this device cannot forget the session", async () => {
  h.accountDeleted.mockRejectedValue(new Error("offline"));
  render(<DeleteAccountScreen />);
  type("Password", "secret");
  type("Type “delete my account”", "delete my account");
  fireEvent.click(button());
  await waitFor(() =>
    expect(h.error.mock.lastCall?.[0]).toBe(
      "Your account is deleted. Close nohmi to finish signing out.",
    ),
  );
});
