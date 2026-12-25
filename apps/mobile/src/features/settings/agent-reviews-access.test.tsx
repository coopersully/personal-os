// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileDataProvider } from "../tasks/data";
import { AgentReviewsScreen } from "./agents";

vi.mock("./phone-page", () => ({ PageBar: () => null }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner",
  epoch: 1,
  callbacks: new Map<string, () => void>(),
  confirm: vi.fn(),
  open: vi.fn(),
  push: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  loading: vi.fn(() => "toast"),
  api: {
    getPersonalOsContext: vi.fn(),
    listAgentAccessWorkItems: vi.fn(),
  },
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: h.owner } },
    session: { epoch: () => h.epoch, api: () => h.api },
  }),
}));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  Stack: { Screen: () => null },
  useNavigation: () => ({
    getState: () => ({ index: 1 }),
    isFocused: () => true,
    addListener: () => () => {},
  }),
  usePreventRemove: () => () => {},
}));
vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Linking: { openURL: h.open },
}));
vi.mock("../../theme", () => ({ useTheme: () => ({}), spacing: {} }));
type Row = { label: string; value?: string; disabled?: boolean; onPress?: () => void };
vi.mock("./settings-row", () => ({
  SettingsRow: ({ label, onPress }: Row) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
  SettingsActionRow: ({ label, disabled, onPress }: Row) => {
    if (onPress) h.callbacks.set(label, onPress);
    return (
      <button type="button" disabled={disabled} onClick={onPress}>
        {label}
      </button>
    );
  },
  SettingsDetailRow: ({ label, value }: Row) => (
    <span>
      {label}: {value}
    </span>
  ),
}));
vi.mock("sonner-native", () => ({
  toast: { error: h.error, success: h.success, loading: h.loading, dismiss: vi.fn() },
}));
vi.mock("../tasks/ui", () => ({
  State: ({ loading, retry, empty }: { loading?: boolean; retry?: () => void; empty?: string }) =>
    loading ? (
      <span>Loading</span>
    ) : retry ? (
      <button type="button" onClick={retry}>
        Retry
      </button>
    ) : (
      <span>{empty}</span>
    ),
  confirm: h.confirm,
}));
vi.mock("../../components/forms/form-rows", () => ({
  formBlock: {},
  Section: ({ children, title }: PropsWithChildren<{ title?: string }>) => (
    <section aria-label={title}>{children}</section>
  ),
  SectionNote: ({ children }: PropsWithChildren) => <p>{children}</p>,
  SectionFootnote: ({ children }: PropsWithChildren) => <p>{children}</p>,
  FormBody: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.callbacks.clear();
  h.owner = "owner";
  h.epoch = 1;
  h.api.getPersonalOsContext
    .mockReset()
    .mockResolvedValue({ links: { agentAccess: "https://fixture.test/settings" } });
  h.api.listAgentAccessWorkItems
    .mockReset()
    .mockResolvedValue({ items: [], unavailableDomains: [], nextCursor: null });
});
afterEach(cleanup);
const show = (children: React.ReactNode) =>
  render(<MobileDataProvider>{children}</MobileDataProvider>);
it("loads review work only on Reviews", async () => {
  show(<AgentReviewsScreen />);
  await screen.findByText("No agent work is waiting.");
  await waitFor(() => expect(h.api.listAgentAccessWorkItems).toHaveBeenCalledWith({ limit: 10 }));
  expect(h.api.getPersonalOsContext).toHaveBeenCalledOnce();
});
it("fences queued page, review and confirmation callbacks through denial, pending retry and fresh authorization", async () => {
  const first = {
    id: "private-first",
    domain: "tasks",
    priority: "high",
    kind: "review",
    title: "Private first review",
    summary: "Private queued summary",
    action: { label: "Review", to: "/tasks/review?id=private" },
  };
  let finish!: (value: unknown) => void;
  h.api.listAgentAccessWorkItems
    .mockResolvedValueOnce({ items: [first], unavailableDomains: [], nextCursor: "second" })
    .mockRejectedValueOnce(
      new ApiClientError({ code: "FORBIDDEN", status: 403, message: "Denied" }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  const view = show(<AgentReviewsScreen />);
  await screen.findByText("Private queued summary");
  await screen.findByRole("button", { name: "Review on the web" });
  const oldLoad = h.callbacks.get("Load more agent work");
  const oldReview = h.callbacks.get("Review on the web");
  if (!oldLoad || !oldReview) throw new Error("Expected mounted native callbacks");
  act(() => oldReview());
  const oldConfirm = h.confirm.mock.calls.at(-1)?.[2] as () => void;
  expect(oldConfirm).toBeTypeOf("function");
  act(() => oldLoad());
  await screen.findByRole("button", { name: "Retry loading agent work" });
  expect(screen.queryByText("Private queued summary")).toBeNull();
  const confirmations = h.confirm.mock.calls.length;
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(h.confirm).toHaveBeenCalledTimes(confirmations);
  expect(h.open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry loading agent work" }));
  await waitFor(() => expect(h.api.listAgentAccessWorkItems).toHaveBeenCalledTimes(3));
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(screen.queryByText("Private queued summary")).toBeNull();
  expect(h.open).not.toHaveBeenCalled();
  await act(async () => finish({ items: [], unavailableDomains: [], nextCursor: null }));
  await screen.findByText("No agent work on this page.");
  expect(screen.queryByText("No agent work is waiting.")).toBeNull();
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(screen.queryByText("Private queued summary")).toBeNull();
  expect(h.api.listAgentAccessWorkItems).toHaveBeenCalledTimes(3);
  expect(h.open).not.toHaveBeenCalled();
  expect(h.confirm).toHaveBeenCalledTimes(confirmations);
  view.unmount();
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(h.open).not.toHaveBeenCalled();
});

it("recovers denied review context explicitly while successful pages stay private and old callbacks remain fenced", async () => {
  const item = {
    id: "context-item",
    domain: "tasks",
    priority: "high",
    kind: "review",
    title: "Context review",
    summary: "Context private summary",
    action: { label: "Review", to: "/tasks/review?id=context" },
  };
  h.api.listAgentAccessWorkItems.mockResolvedValue({
    items: [item],
    unavailableDomains: [],
    nextCursor: "next",
  });
  let refetchContext: (() => Promise<unknown>) | undefined;
  function ReviewContextFixture() {
    const client = useQueryClient();
    refetchContext = () =>
      client.refetchQueries({
        queryKey: ["settings", h.owner, h.epoch, "agent-context"],
        exact: true,
      });
    return <AgentReviewsScreen />;
  }
  show(<ReviewContextFixture />);
  await screen.findByRole("button", { name: "Review on the web" });
  const oldReview = h.callbacks.get("Review on the web");
  const oldLoad = h.callbacks.get("Load more agent work");
  if (!oldReview || !oldLoad || !refetchContext) throw new Error("Expected live context fixture");
  act(() => oldReview());
  const oldConfirm = h.confirm.mock.calls.at(-1)?.[2] as () => void;
  h.api.getPersonalOsContext.mockRejectedValueOnce(
    new ApiClientError({ code: "FORBIDDEN", status: 403, message: "Context denied" }),
  );
  await act(async () => refetchContext?.());
  await screen.findByRole("button", { name: "Retry web review links" });
  expect(h.error).toHaveBeenCalledOnce();
  expect(screen.queryByText("Context private summary")).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry loading agent work" })).toBeNull();
  let finish!: (value: unknown) => void;
  h.api.getPersonalOsContext.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry web review links" }));
  await waitFor(() => expect(h.api.getPersonalOsContext).toHaveBeenCalledTimes(3));
  expect(screen.queryByRole("button", { name: "Review on the web" })).toBeNull();
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(screen.queryByText("Context private summary")).toBeNull();
  expect(h.open).not.toHaveBeenCalled();
  await act(async () => finish({ links: { agentAccess: "https://authorized-new.test/settings" } }));
  await screen.findByRole("button", { name: "Review on the web" });
  expect(screen.queryByRole("button", { name: "Retry web review links" })).toBeNull();
  await act(async () => {
    oldLoad();
    oldReview();
    oldConfirm();
  });
  expect(h.open).not.toHaveBeenCalled();
  expect(h.api.listAgentAccessWorkItems).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "Review on the web" }));
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
  expect(h.open).toHaveBeenCalledWith("https://authorized-new.test/tasks/review?id=context");
  expect(h.api.getPersonalOsContext).toHaveBeenCalledTimes(3);
});
