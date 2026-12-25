// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { type OAuthApproval, packAuthorizeRequest } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ConnectAppScreen } from "./connect-app";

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
  api: { getOAuthApproval: vi.fn(), approveOAuth: vi.fn() },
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
    session: { api: () => h.api, epoch: () => 1 },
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
};
const open = (search = `?request=${packAuthorizeRequest(fields)}`) => {
  const client = new QueryClient();
  const Wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<ConnectAppScreen email="sam@example.test" search={search} />, { wrapper: Wrapper });
};

beforeEach(() => {
  vi.clearAllMocks();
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
  });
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
  // The name is the app's own claim, so it stays a plain letter and the real address is shown.
  expect(await screen.findByTestId("mark")).not.toHaveTextContent(/^claude$/);
  expect(screen.getByText("claude.example.com")).toBeInTheDocument();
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
    }),
  );
});

it("reports a failed approval in a toast and lets the person try again", async () => {
  h.api.approveOAuth.mockRejectedValueOnce(new Error("Couldn’t save it."));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "Connect" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  expect(screen.queryByText("Couldn’t save it.")).toBeNull();
  expect(h.assign).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Connect" })).toBeEnabled();
});

it("explains a refused or broken link instead of asking for access", async () => {
  h.api.getOAuthApproval.mockRejectedValueOnce(
    new ApiClientError({ code: "forbidden", message: "Verify your email first.", status: 403 }),
  );
  open();
  expect(await screen.findByText("Verify your email first.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
  cleanup();
  open("?request=cut");
  expect(screen.getByText(/Part of the link is missing/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open nohmi" }));
  expect(h.navigate).toHaveBeenCalledWith("/", { replace: true });
});
