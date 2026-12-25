// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentReviewsScreen } from "./agents";

// These tests render the real shared sections and rows (form-rows, settings-row) so they
// prove each Agents screen is laid out with the standard Settings components.
vi.mock("./phone-page", () => ({ PageBar: () => null }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  workspaces: undefined as string[] | undefined,
  confirm: vi.fn(),
  openURL: vi.fn(),
  resources: {} as Record<string, unknown>,
  errors: new Set<string>(),
  pending: new Set<string>(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("../../components/forms/form-save", () => ({ FormSave: () => null }));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => undefined }));
vi.mock("../../components/forms/enum-choice", () => ({ EnumChoice: () => null }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "fixture", workspaces: h.workspaces } },
    session: { epoch: () => 1 },
  }),
}));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", async (original) => ({
  ...(await original<typeof import("../tasks/ui")>()),
  confirm: h.confirm,
}));
vi.mock("./data", () => ({
  useSettingsResource: (key: string) => {
    const waiting = h.pending.has(key) || h.errors.has(key);
    return {
      data: waiting ? undefined : h.resources[key],
      isPending: h.pending.has(key),
      isError: h.errors.has(key),
      isSuccess: !waiting,
      isFetching: h.pending.has(key),
      error: h.errors.has(key) ? new Error("Unavailable") : null,
      refetch: vi.fn(),
    };
  },
  useSettingsAction: () => ({ pending: false, run: vi.fn() }),
}));

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  h.workspaces = undefined;
  h.errors.clear();
  h.pending.clear();
  h.resources = {
    "agent-context": { links: { agentAccess: "https://app.example.com/settings" } },
    "agent-work-items-root": { items: [], nextCursor: null, unavailableDomains: [] },
  };
});

const groups = () => screen.queryAllByTestId("form-group");
const headings = () => screen.queryAllByRole("heading").map((heading) => heading.textContent);
/** Every visible string lives in a shared group or its heading; footnotes are named. */
function expectStandardLayout(view: ReactElement, footnotes: RegExp[] = []) {
  const { container } = render(view);
  const loose = [...container.querySelectorAll("span")]
    .filter((text) => !text.closest('[data-testid="form-group"]'))
    .map((text) => text.textContent ?? "");
  expect(loose).toHaveLength(footnotes.length);
  footnotes.forEach((footnote, index) => {
    expect(loose[index]).toMatch(footnote);
  });
  // Raw permission identifiers such as "mail:read" are never shown to a person.
  expect(container.textContent).not.toMatch(/\b[a-z]+:(read|write|execute|maintain)\b/);
  return container;
}
const inGroup = (text: string | RegExp) => {
  const node = screen.getByText(text);
  expect(node.closest('[data-testid="form-group"]')).not.toBeNull();
  return node;
};

const workItem = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  domain: "finances",
  priority: "high",
  kind: "review",
  title: `Categorize ${id}`,
  summary: `Summary for ${id}`,
  preview: [
    { label: "Condition", value: "Merchant is Corner Market" },
    { label: "Proposed action", value: "Set category to Groceries" },
  ],
  action: { label: "Review", to: `/finances/reviews?id=${id}` },
  ...overrides,
});
const reviews = (items: unknown[], more: string | null = null, unavailable: string[] = []) => ({
  items,
  nextCursor: more,
  unavailableDomains: unavailable,
});

describe("Agent reviews", () => {
  it("explains the screen and says when nothing is waiting", () => {
    expectStandardLayout(<AgentReviewsScreen />);
    expect(headings()).toEqual(["Waiting for you"]);
    inGroup(/You finish each item on the web/);
    inGroup("No agent work is waiting.");
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("does not claim nothing is waiting while work is loading or failed to load", () => {
    h.pending.add("agent-work-items-root");
    const view = render(<AgentReviewsScreen />);
    expect(screen.getByRole("progressbar")).toBeVisible();
    expect(screen.queryByText("No agent work is waiting.")).toBeNull();
    h.pending.clear();
    h.errors.add("agent-work-items-root");
    view.rerender(<AgentReviewsScreen />);
    expect(screen.getByRole("button", { name: "Retry loading agent work" })).toBeVisible();
    expect(screen.queryByText("No agent work is waiting.")).toBeNull();
  });
  it("shows one review as its own group of labelled rows with a web handoff", () => {
    h.resources["agent-work-items-root"] = reviews([workItem("groceries")]);
    expectStandardLayout(<AgentReviewsScreen />);
    expect(headings()).toEqual(["Waiting for you", "Finances · Review"]);
    expect(screen.queryByText("No agent work is waiting.")).toBeNull();
    const review = within(groups()[1] as HTMLElement);
    for (const text of [
      "Categorize groceries",
      "Summary for groceries",
      "Priority",
      "High",
      "Condition",
      "Merchant is Corner Market",
      "Proposed action",
      "Set category to Groceries",
    ])
      expect(review.getByText(text)).toBeVisible();
    // Preview values get the full row width under their label, not a narrow trailing column.
    for (const label of ["Condition", "Proposed action"])
      expect(review.getByText(label).parentElement).toHaveAttribute("data-testid", "detail-block");
    expect(review.getByText("Priority").parentElement).not.toHaveAttribute("data-testid");
    fireEvent.click(review.getByRole("button", { name: "Review on the web" }));
    expect(h.confirm).toHaveBeenCalledWith(
      "Continue on the web?",
      expect.stringContaining("does not approve or apply anything"),
      expect.any(Function),
    );
    expect(h.openURL).not.toHaveBeenCalled();
  });
  it("gives several items a group each, names their workspace and kind, and offers more", () => {
    h.resources["agent-work-items-root"] = reviews(
      [
        workItem("groceries"),
        workItem("mail-rule", { domain: "mail", kind: "attention", priority: "person_review" }),
        workItem("account", { domain: null, priority: "blocked", action: null, preview: [] }),
      ],
      "next",
      ["calendar", "tasks"],
    );
    expectStandardLayout(<AgentReviewsScreen />);
    expect(headings()).toEqual([
      "Waiting for you",
      "Finances · Review",
      "Mail · Attention",
      "Account · Review",
    ]);
    inGroup("Could not load Calendar, Tasks. Other work remains visible.");
    expect(within(groups()[2] as HTMLElement).getByText("Needs your review")).toBeVisible();
    const account = within(groups()[3] as HTMLElement);
    expect(account.getByText("Blocked")).toBeVisible();
    expect(account.queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Review on the web" })).toHaveLength(2);
    const more = screen.getByRole("button", { name: "Load more agent work" });
    expect(more.closest('[data-testid="form-group"]')).not.toBeNull();
  });
  it("does not offer a web handoff until the review links have loaded", () => {
    h.resources["agent-work-items-root"] = reviews([workItem("groceries")]);
    h.errors.add("agent-context");
    render(<AgentReviewsScreen />);
    expect(screen.queryByRole("button", { name: "Review on the web" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry web review links" })).toBeVisible();
  });
});
