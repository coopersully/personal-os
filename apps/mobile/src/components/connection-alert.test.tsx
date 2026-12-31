// @vitest-environment jsdom
import type { ConnectionProblem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  problems: vi.fn(async (): Promise<unknown[]> => []),
  push: vi.fn(),
  setParams: vi.fn(),
  params: {} as { reconnect?: string },
  ios: true,
}));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("expo-router", () => ({
  router: { push: h.push, setParams: h.setParams },
  useLocalSearchParams: () => h.params,
}));
vi.mock("../features/auth/context", () => ({
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { epoch: () => 0, api: () => ({ listConnectionProblems: h.problems }) },
  }),
}));
vi.mock("../features/calendar/shown-zone", () => ({ useShownTimeZone: () => "America/Chicago" }));
vi.mock("../features/finances/plaid-link", () => ({ canLinkBank: () => h.ios }));
vi.mock("../features/settings/provider-mark", () => ({ markOnLight: () => undefined }));
vi.mock("../features/shell/leave-page", () => ({ leavePage: (go: () => void) => go() }));
vi.mock("./icons", () => ({ Icon: () => null }));

import { ShownPage } from "../navigation/shown";
import { ConnectionAlert } from "./connection-alert";
import { useRepairFromAlert } from "./connection-repair";

const google: ConnectionProblem = {
  id: "f1000000-0000-4000-8000-0000000000f1",
  provider: "google",
  name: "sam@example.com",
  workspaces: ["mail", "calendar"],
  fix: "reconnect",
  lastWorkedAt: "2026-12-05T19:14:00.000Z",
  financeAccountId: null,
};
const bank: ConnectionProblem = {
  ...google,
  id: "f1000000-0000-4000-8000-0000000000f2",
  provider: "plaid",
  name: "Hometown Bank",
  workspaces: ["finances"],
  financeAccountId: "f1000000-0000-4000-8000-0000000000f3",
};

beforeEach(() => {
  h.problems.mockReset().mockResolvedValue([]);
  h.push.mockClear();
  h.setParams.mockClear();
  h.params = {};
  h.ios = true;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function show(workspace?: "mail" | "calendar" | "finances") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = (shown: boolean) => (
    <QueryClientProvider client={client}>
      <ShownPage shown={shown}>
        <ConnectionAlert {...(workspace ? { workspace } : {})} />
      </ShownPage>
    </QueryClientProvider>
  );
  const view = render(page(true));
  return { client, turn: (shown: boolean) => view.rerender(page(shown)) };
}

it("says what is missing here, has no way to dismiss it, and opens the reconnect", async () => {
  h.problems.mockResolvedValue([google, bank]);
  show("mail");
  expect(await screen.findByText("No new email")).toBeTruthy();
  expect(screen.getByText("Since Dec 5 · sam@example.com")).toBeTruthy();
  expect(
    screen.getByLabelText(
      "No new email. Google stopped letting nohmi into sam@example.com. Since Dec 5.",
    ),
  ).toBeTruthy();
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Reconnect: sam@example.com" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/settings/connections/account",
    params: { id: google.id, reconnect: "1" },
  });
});

it("stays one row on Today, with what the person can fix first and the rest counted", async () => {
  h.problems.mockResolvedValue([{ ...google, fix: "wait" }, bank]);
  show();
  expect(await screen.findByText("No new transactions")).toBeTruthy();
  expect(screen.getByText("Since Dec 5 · +1 more")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Reconnect: Hometown Bank" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-account",
    params: { id: bank.financeAccountId, reconnect: "1" },
  });
});

it("promises a bank sign-in only where there is one", async () => {
  h.ios = false;
  h.problems.mockResolvedValue([bank]);
  show("finances");
  expect(await screen.findByText("Fix on your iPhone")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "See account: Hometown Bank" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/finance-account",
    params: { id: bank.financeAccountId },
  });
});

it("asks for nothing while nohmi keeps trying", async () => {
  h.problems.mockResolvedValue([{ ...google, fix: "wait" }]);
  show("calendar");
  expect(await screen.findByText("No new events")).toBeTruthy();
  expect(screen.queryByText("Reconnect")).toBeNull();
  expect(screen.getByRole("button", { name: "See account: sam@example.com" })).toBeTruthy();
});

it("stays until the connection works, and checks again when the page is shown", async () => {
  h.problems.mockResolvedValue([google]);
  const { client, turn } = show("mail");
  await screen.findByRole("alert");
  // A check that fails proves nothing, so the alert holds.
  h.problems.mockRejectedValueOnce(new Error("offline"));
  await act(() => client.invalidateQueries());
  expect(screen.getByRole("alert")).toBeTruthy();
  turn(false);
  h.problems.mockResolvedValue([]);
  vi.useFakeTimers({ now: Date.now() + 20_000, toFake: ["Date"] });
  turn(true);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

it("starts the repair once, when an alert asked for it and the page is ready", () => {
  vi.useFakeTimers();
  const start = vi.fn();
  function Page({ ready }: { ready: boolean }) {
    useRepairFromAlert(ready ? start : undefined);
    return null;
  }
  const plain = render(<Page ready />);
  vi.advanceTimersByTime(2000);
  expect(start).not.toHaveBeenCalled();
  plain.unmount();
  h.params = { reconnect: "1" };
  const view = render(<Page ready={false} />);
  vi.advanceTimersByTime(2000);
  expect(start).not.toHaveBeenCalled();
  view.rerender(<Page ready />);
  view.rerender(<Page ready />);
  vi.advanceTimersByTime(2000);
  expect(start).toHaveBeenCalledTimes(1);
  expect(h.setParams).toHaveBeenCalledWith({ reconnect: "" });
});
