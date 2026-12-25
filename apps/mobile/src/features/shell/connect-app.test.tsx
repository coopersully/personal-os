// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { type OAuthApproval, packAuthorizeRequest, type User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectAppScreen } from "./connect-app";
import { rememberPendingConnect, takePendingConnect } from "./pending-connect";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  assign: vi.fn(),
  toast: { loading: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  acceptUserUpdate: vi.fn(),
  api: {
    getOAuthApproval: vi.fn(),
    approveOAuth: vi.fn(),
    getMe: vi.fn(),
    resendEmailVerification: vi.fn(),
  },
}));
vi.mock("react-native", async () => await import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), h.toast) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/header-circle", () => ({
  HeaderCircle: () => null,
  headerTone: vi.fn(),
}));
vi.mock("../../components/nohmi-mark", () => ({ NohmiMark: () => null }));
vi.mock("../settings/provider-mark", () => ({
  ProviderMark: ({ brand }: { brand: string }) => <i data-testid="mark">{brand}</i>,
}));
vi.mock("./navigate", () => ({ shellNavigate: h.navigate }));
vi.mock("../auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { api: () => h.api, epoch: () => 1, acceptUserUpdate: h.acceptUserUpdate },
  }),
}));

const fields = {
  client_id: "client",
  code_challenge: "a".repeat(43),
  code_challenge_method: "S256" as const,
  redirect_uri: "https://claude.ai/callback",
  resource: "https://mcp.nohmi.xyz/mcp",
  state: "s1",
};
const approval: OAuthApproval = {
  clientName: "Claude",
  returnsTo: "claude.ai",
  cancelUrl: "https://claude.ai/callback?error=access_denied&state=s1",
  options: [
    { area: "mail", levels: ["off", "read", "change"] },
    { area: "finances", levels: ["off", "read", "change"] },
  ],
  allOrNothing: false,
  earlier: null,
};
const link = `?request=${packAuthorizeRequest(fields)}`;
const open = (search = link, emailVerified = true) => {
  const user = { id: "owner", email: "sam@example.test", emailVerified } as User;
  const client = new QueryClient();
  const Wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<ConnectAppScreen user={user} search={search} />, { wrapper: Wrapper });
};

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  h.toast.loading.mockReturnValue("toast-id");
  h.api.getOAuthApproval.mockResolvedValue(approval);
  h.api.approveOAuth.mockResolvedValue("https://claude.ai/callback?code=c&state=s1");
  vi.stubGlobal("location", { ...window.location, assign: h.assign });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("grants what the person chose and returns to the app", async () => {
  open();
  expect(
    await screen.findByRole("heading", { name: "What can Claude do in nohmi?" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Finances: Read" }));
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() =>
    expect(h.assign).toHaveBeenCalledWith("https://claude.ai/callback?code=c&state=s1"),
  );
  expect(h.api.approveOAuth).toHaveBeenCalledWith({
    request: fields,
    access: { mail: "change", finances: "read" },
    account: "owner",
  });
  expect(h.toast.loading).toHaveBeenCalledWith("Connecting Claude…");
  expect(h.toast.success).toHaveBeenCalledWith("Claude is connected", { id: "toast-id" });
  // Coming back to the page as it was left lets the person choose again.
  expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
  fireEvent(window, new Event("pageshow"));
  expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
});

it("needs something on, and Cancel tells the app no", async () => {
  open();
  fireEvent.click(await screen.findByRole("radio", { name: "Mail: Off" }));
  fireEvent.click(screen.getByRole("radio", { name: "Finances: Off" }));
  expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(h.assign).toHaveBeenCalledWith(approval.cancelUrl);
  expect(h.api.approveOAuth).not.toHaveBeenCalled();
});

it("gives Claude's mark only to Claude's own address", async () => {
  open();
  expect(await screen.findByTestId("mark")).toHaveTextContent("claude");
  cleanup();
  h.api.getOAuthApproval.mockResolvedValue({ ...approval, returnsTo: "claude.example.com" });
  open();
  // The name is the app's own claim, so it gets a plain letter and the real address is shown.
  expect(await screen.findByText("claude.example.com")).toBeInTheDocument();
  expect(screen.queryByTestId("mark")).toBeNull();
  expect(screen.getByText("C")).toBeInTheDocument();
});

it("offers no choice when an app needs everything it asked for", async () => {
  h.api.getOAuthApproval.mockResolvedValue({
    ...approval,
    options: [{ area: "texting", levels: ["off", "read", "change"] }],
    allOrNothing: true,
  });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
  expect(screen.queryByRole("radio")).toBeNull();
  await waitFor(() =>
    expect(h.api.approveOAuth).toHaveBeenCalledWith({
      request: fields,
      access: { texting: "change" },
      account: "owner",
    }),
  );
});

it("says above the buttons why an approval failed and lets the person try again", async () => {
  h.api.approveOAuth.mockRejectedValueOnce(new Error("Couldn’t save it."));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t confirm the result.");
  expect(h.assign).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
});

it("explains a refused or broken link instead of asking for access", async () => {
  h.api.getOAuthApproval.mockRejectedValueOnce(
    new ApiClientError({ code: "invalid_request", message: "This app is unknown.", status: 400 }),
  );
  open();
  expect(await screen.findByText("This app is unknown.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
  cleanup();
  open("?request=cut");
  expect(screen.getByText(/Part of the link is missing/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open nohmi" }));
  expect(h.navigate).toHaveBeenCalledWith("/", { replace: true });
});

it("carries on the earlier agent with the access it had, unless the person says no", async () => {
  h.api.getOAuthApproval.mockResolvedValue({
    ...approval,
    earlier: { connectionId: "before", lastUsedAt: null, access: { mail: "read" } },
  });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
  await waitFor(() =>
    expect(h.api.approveOAuth).toHaveBeenCalledWith({
      request: fields,
      access: { mail: "read", finances: "off" },
      account: "owner",
      sameAs: "before",
    }),
  );
  fireEvent(window, new Event("pageshow"));
  fireEvent.click(screen.getByRole("switch", { name: "Same agent as before" }));
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() =>
    expect(h.api.approveOAuth).toHaveBeenLastCalledWith({
      request: fields,
      access: { mail: "change", finances: "change" },
      account: "owner",
    }),
  );
});

it("tells the app when the account has nothing it asked for", async () => {
  h.api.getOAuthApproval.mockResolvedValue({ ...approval, options: [] });
  open();
  expect(
    await screen.findByRole("heading", { name: "Claude can’t use this account" }),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Go back" }));
  expect(h.assign).toHaveBeenCalledWith(approval.cancelUrl);
});

it("holds the request until the email is confirmed, for this tab and the emailed link", async () => {
  open(link, false);
  expect(
    screen.getByRole("heading", { name: "Confirm your email to connect this app" }),
  ).toBeInTheDocument();
  expect(h.api.getOAuthApproval).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Send another" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Sent to sam@example.test", { id: "toast-id" }),
  );
  h.api.getMe.mockResolvedValueOnce({ id: "owner", emailVerified: false });
  fireEvent.click(screen.getByRole("button", { name: "I confirmed it" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Not confirmed yet. Open the link we sent.", {
      id: "toast-id",
    }),
  );
  expect(h.acceptUserUpdate).not.toHaveBeenCalled();
  const confirmed = { id: "owner", emailVerified: true };
  h.api.getMe.mockResolvedValue(confirmed);
  fireEvent.click(screen.getByRole("button", { name: "I confirmed it" }));
  await waitFor(() => expect(h.acceptUserUpdate).toHaveBeenCalledWith(confirmed, 1));
  expect(takePendingConnect()).toBe(`/connect${link}`);
  expect(takePendingConnect()).toBeUndefined();
});

it("forgets a waiting request once it is shown, expired or unreadable", async () => {
  rememberPendingConnect(link);
  open();
  await screen.findByRole("button", { name: "Connect" });
  expect(takePendingConnect()).toBeUndefined();
  rememberPendingConnect("?request=cut");
  expect(takePendingConnect()).toBeUndefined();
  rememberPendingConnect(link);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 25 * 60 * 60_000);
  expect(takePendingConnect()).toBeUndefined();
  vi.restoreAllMocks();
});
