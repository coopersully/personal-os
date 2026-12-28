// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { agentWorkItemUrl } from "./agent-reviews";
import { AgentReviewsScreen } from "./agents";

vi.mock("./phone-page", () => ({ PageBar: () => null }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  confirm: vi.fn(),
  refresh: vi.fn(),
  run: vi.fn(),
  resources: {} as Record<string, unknown>,
  error: vi.fn(),
  success: vi.fn(),
  api: {} as Record<string, unknown>,
  openURL: vi.fn(),
  errors: new Set<string>(),
}));
vi.mock("react-native", () => ({
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  Image: ({ source }: { source: string }) => <img alt="" src={source} />,
  Linking: { openURL: h.openURL },
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  View: ({ children, style }: PropsWithChildren<{ style?: object }>) => (
    <div style={style}>{children}</div>
  ),
}));
vi.mock("expo-router", () => ({
  router: { push: vi.fn() },
  Stack: { Screen: () => null },
  useNavigation: () => ({
    getState: () => ({ index: 1 }),
    isFocused: () => true,
    addListener: () => () => {},
  }),
}));
vi.mock("../auth/context", () => ({
  useAuth: () => ({ state: { user: { id: "fixture" } }, session: { epoch: () => 1 } }),
}));
type Row = { label: string; value?: string; disabled?: boolean; onPress?: () => void };
vi.mock("./settings-row", () => ({
  SettingsRow: ({ label, onPress }: Row) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
  SettingsActionRow: ({ label, disabled, onPress }: Row) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
  SettingsDetailRow: ({ label, value }: Row) => (
    <span>
      {label}: {value}
    </span>
  ),
}));
vi.mock("../../theme", () => ({ useTheme: () => ({}), spacing: {} }));
vi.mock("./data", async () => {
  const { useState } = await import("react");
  return {
    useSettingsResource: (key: string) => {
      const [, refresh] = useState(0);
      return {
        data: h.resources[key],
        isPending: false,
        isError: h.errors.has(key),
        isFetching: false,
        refetch: async () => {
          const result = await h.refresh(key);
          refresh((value) => value + 1);
          return result;
        },
      };
    },
    useSettingsAction: () => {
      const [pending, setPending] = useState(false);
      return {
        pending,
        run: async (action: unknown, success?: unknown) => {
          setPending(true);
          try {
            return await h.run(action, success);
          } finally {
            setPending(false);
          }
        },
      };
    },
  };
});
vi.mock("../tasks/ui", () => ({
  State: ({ loading, retry, empty }: { loading?: boolean; retry?: () => void; empty?: string }) =>
    loading ? (
      <span role="progressbar" />
    ) : retry ? (
      <button type="button" onClick={retry}>
        Retry loading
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
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  h.errors.clear();
  h.refresh.mockReset().mockImplementation(async (key) => ({ data: h.resources[key] }));
  h.resources = {};
  h.run.mockImplementation(async (action, success) => {
    try {
      const value = await action(h.api);
      if (success) h.success(success);
      return { ok: true, value };
    } catch (error) {
      h.error(error);
      return { ok: false };
    }
  });
});
it("keeps web review handoffs on the authoritative HTTPS origin", () => {
  expect(
    agentWorkItemUrl(
      "https://app.example.com/settings?section=workspace-access",
      "/finances/reviews?id=fixture",
    ),
  ).toBe("https://app.example.com/finances/reviews?id=fixture");
  for (const path of ["https://evil.example", "//evil.example", "/\\evil.example"])
    expect(() => agentWorkItemUrl("https://app.example.com/settings", path)).toThrow();
  expect(() => agentWorkItemUrl("http://app.example.com/settings", "/finances")).toThrow();
});

vi.mock("sonner-native", () => ({ error: h.error }));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));

const approve = async () => {
  await act(async () => h.confirm.mock.calls.at(-1)?.[2]());
};
it("retains earlier work pages across a later read failure and only hands confirmed reviews to the authoritative web origin", async () => {
  const first = {
    id: "first",
    domain: "tasks",
    priority: "high",
    kind: "review",
    title: "Review first item",
    summary: "First summary",
    preview: [{ label: "Workspace", value: "Tasks" }],
    action: { label: "Review", to: "/tasks/review?id=first" },
  };
  h.resources["agent-context"] = { links: { agentAccess: "https://app.example.com/settings" } };
  h.resources["agent-work-items-root"] = {
    items: [first],
    nextCursor: "second",
    unavailableDomains: ["mail"],
  };
  h.errors.add("agent-work-items-second");
  h.refresh.mockImplementation(async (key) => {
    if (key === "agent-work-items-second") {
      h.errors.delete(key);
      h.resources[key] = {
        items: [
          first,
          {
            ...first,
            id: "next",
            title: "Review next item",
            summary: "Next summary",
            action: null,
          },
        ],
        nextCursor: null,
        unavailableDomains: [],
      };
    }
    return { data: h.resources[key] };
  });
  h.openURL.mockResolvedValue(undefined);
  render(<AgentReviewsScreen />);
  expect(screen.getByText(/Could not load Mail\./)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Load more agent work" }));
  expect(screen.getByText("First summary")).toBeVisible();
  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Retry loading agent work" })),
  );
  expect(screen.getByText("Next summary")).toBeVisible();
  expect(screen.getAllByText("First summary")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Review on the web" }));
  expect(h.openURL).not.toHaveBeenCalled();
  await approve();
  expect(h.openURL).toHaveBeenCalledWith("https://app.example.com/tasks/review?id=first");
  expect(h.success).toHaveBeenCalledWith({
    unseen: "Requested opening the web flow",
  });
});
it("reads the web review links again after a failure", async () => {
  h.errors.add("agent-context");
  render(<AgentReviewsScreen />);
  fireEvent.click(screen.getByText("Retry web review links"));
  await waitFor(() => expect(h.refresh).toHaveBeenCalledWith("agent-context"));
});

it("rejects control-character-normalized cross-origin review paths", () => {
  expect(() =>
    agentWorkItemUrl("https://fixture.test/settings", "/\t/foreign.test/private"),
  ).toThrow("The web review address is invalid.");
});

it("identifies account-level agent work without assigning a workspace or fabricating an action", () => {
  h.resources["agent-context"] = { links: { agentAccess: "https://fixture.test/settings" } };
  h.resources["agent-work-items-root"] = {
    items: [
      {
        id: "account-work",
        domain: null,
        priority: "normal",
        kind: "review",
        title: "Account review",
        summary: "Account-level work",
        action: null,
      },
    ],
    unavailableDomains: [],
    nextCursor: null,
  };
  render(<AgentReviewsScreen />);
  expect(screen.getByLabelText("Account · Review")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Review on the web" })).toBeNull();
});
