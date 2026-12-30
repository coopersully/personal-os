// @vitest-environment jsdom
import type { FinanceDecision } from "@personal-os/api-client/decisions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HeaderPage } from "../../components/header-page";
import { shopEvidence, shopQuestions, TidyUp } from "./tidy-up";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
const h = vi.hoisted(() => ({
  page: undefined as HeaderPage | undefined,
  navigate: vi.fn(),
  getFinanceInbox: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  undoFinanceReviewAnswer: vi.fn(),
  listDecisionDeferrals: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  previewFinanceRule: vi.fn(),
  manageFinanceRule: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: (page: HeaderPage) => {
    h.page = page;
  },
}));
vi.mock("./data", () => ({
  useFinance: () => ({ api: h, owner: "owner", currentSession: () => true }),
}));
vi.mock("../appearance/data", () => ({ useAppearances: () => [] }));
vi.mock("./ui", () => ({ ReadState: ({ children }: PropsWithChildren) => children }));
vi.mock("expo-router", () => ({ router: { navigate: h.navigate, push: vi.fn() } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));

const EATING = "f1000000-0000-4000-8000-000000000001";
const HOME = "f1000000-0000-4000-8000-000000000002";
const row = (id: string, merchant: string, extra: Record<string, unknown> = {}) => {
  const { categoryId = EATING, date = "2026-11-16", ...rest } = extra;
  return {
    id,
    revision: "1",
    status: "open",
    context: {
      revision: "2",
      merchant,
      amount: 22,
      currencyCode: "USD",
      direction: "expense",
      pending: false,
      accountName: "Checking",
      date,
    },
    proposedResolution: { type: "confirm_classification", categoryId },
    ...rest,
  };
};
let open: ReturnType<typeof row>[];
beforeEach(() => {
  open = [
    row("lamp", "Lamp store", { categoryId: HOME }),
    row("a", "SQ *CORNER COFFEE"),
    row("b", "APLPAY CORNER COFFEE", { date: "2026-12-02" }),
  ];
  h.getFinanceInbox.mockImplementation(async () => ({ data: open }));
  h.getFinanceCategories.mockResolvedValue([
    { id: EATING, name: "Eating out" },
    { id: HOME, name: "Home" },
  ]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.answerFinanceReview.mockImplementation(async (id: string) => {
    open = open.filter((item) => item.id !== id);
  });
  h.getFinanceReviewHistoryItem.mockImplementation(async () => {
    const [, input] = h.answerFinanceReview.mock.lastCall ?? [];
    return {
      status: "resolved",
      revision: "1",
      resolution: { ...input.resolution, answer: input.answer },
      provenance: null,
    };
  });
  h.undoFinanceReviewAnswer.mockReset();
  h.previewFinanceRule.mockResolvedValue({ prior: null, revision: "r" });
  h.manageFinanceRule.mockResolvedValue({ outcome: "completed", data: { id: "rule" } });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const onBack = vi.fn();
const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
    >
      <TidyUp onBack={onBack} />
    </QueryClientProvider>,
  );
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const menu = (label: string) =>
  act(async () => h.page?.menu?.find((item) => item.label === label)?.onPress());

it("asks once per shop and remembers the answer", async () => {
  mount();
  expect(await screen.findByRole("heading", { name: "3 charges, 2 shops" })).toBeTruthy();
  // The answer that settles the most comes first.
  expect(screen.getByText("Corner Coffee · 2 charges")).toBeTruthy();
  expect(screen.getByText("Always file under Eating out?")).toBeTruthy();
  expect(screen.getByText("$44 since November")).toBeTruthy();
  press(/^File all 2/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("2 charges filed. The next one will be too.", {
      id: "toast",
    }),
  );
  expect(h.answerFinanceReview.mock.calls.map(([id]) => id).sort()).toEqual(["a", "b"]);
  expect(h.manageFinanceRule.mock.calls.map(([input]) => input.merchant).sort()).toEqual([
    "APLPAY CORNER COFFEE",
    "SQ *CORNER COFFEE",
  ]);
  expect(await screen.findByText("Lamp store · 1 charge")).toBeTruthy();
  h.previewFinanceRule.mockRejectedValue(new Error("offline"));
  press(/^File (all|it)/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith(
      "1 charge filed. I’ll ask again about the next one.",
      { id: "toast" },
    ),
  );
  expect(await screen.findByRole("heading", { name: "All tidy" })).toBeTruthy();
});

it("files only the chosen charges, and only those are remembered nowhere", async () => {
  mount();
  await screen.findByText("Always file under Eating out?");
  press(/^\$44 since.*See the charges$/);
  fireEvent.click(screen.getAllByRole("checkbox")[0] as HTMLElement);
  expect(screen.getByText("File this one under Eating out?")).toBeTruthy();
  press(/^\$.*Hide the details$/);
  press(/^File (all|it)/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("1 charge filed", { id: "toast" }),
  );
  expect(h.answerFinanceReview).toHaveBeenCalledOnce();
  expect(h.manageFinanceRule).not.toHaveBeenCalled();
});

it("leaves charges alone after No, and can answer without remembering", async () => {
  mount();
  await screen.findByText("Always file under Eating out?");
  await menu("Don’t remember my answer");
  expect(screen.getByText("File these 2 under Eating out?")).toBeTruthy();
  press(/^Leave as is/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("2 charges left as they were", { id: "toast" }),
  );
  expect(h.manageFinanceRule).not.toHaveBeenCalled();
  await screen.findByText("Always file under Home?");
  press(/^\$.*Choose another category$/);
  expect(screen.getByRole("button", { name: /^\$.*Hide the details$/ })).toBeTruthy();
});

it("puts a shop off until tomorrow and says when it couldn't", async () => {
  mount();
  await screen.findByText("Always file under Eating out?");
  h.deferWorkspaceDecision.mockRejectedValueOnce(new Error("offline"));
  await menu("Remind me tomorrow");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-12-17",
    deferred: ["a", "b"].map((id) => ({ workspace: "finances", id, revision: "1" })),
  });
  await menu("Remind me tomorrow");
  expect(await screen.findByRole("heading", { name: "1 charge, 1 shop" })).toBeTruthy();
  expect(h.toast.success).toHaveBeenCalledWith("Hidden until tomorrow", { id: "toast" });
  await menu("Reviews and approvals");
  expect(h.navigate).toHaveBeenCalledWith({
    pathname: "/finances/assistant",
    params: { view: "For you" },
  });
  h.page?.detail?.onBack?.();
  expect(onBack).toHaveBeenCalledOnce();
});

it("keeps a charge with a note or still pending on its own", () => {
  const decision = (id: string, date: string, extra = {}, tx = {}) =>
    ({
      id,
      note: null,
      proposal: { categoryId: EATING },
      transaction: {
        merchant: "Corner Coffee",
        amount: 4.5,
        currencyCode: "USD",
        direction: "expense",
        pending: false,
        date,
        ...tx,
      },
      ...extra,
    }) as unknown as FinanceDecision;
  const rows = [
    decision("a", "2025-12-30"),
    decision("b", "2026-01-02"),
    decision("noted", "2026-01-02", { note: "With Sam" }),
    decision("pending", "2026-01-02", {}, { pending: true }),
  ];
  expect(shopQuestions(rows).map((item) => item.reviews.map(({ id }) => id))).toEqual([
    ["a", "b"],
    ["noted"],
    ["pending"],
  ]);
  expect(shopEvidence(rows.slice(0, 2))).toBe("$9 since December 2025.");
  expect(shopEvidence(rows.slice(0, 1))).toBe("$4.50 on Dec 30.");
});

it("forgets the shop on Undo even when its charge can't be taken back, and says so", async () => {
  h.getFinanceReviewHistoryItem.mockImplementation(async () => {
    const [, input] = h.answerFinanceReview.mock.lastCall ?? [];
    return {
      status: "resolved",
      revision: "2",
      resolution: { ...input.resolution, answer: input.answer },
      resolutionProvenance: {
        actorType: "user",
        undo: { until: new Date(Date.now() + 60_000).toISOString() },
      },
    };
  });
  h.undoFinanceReviewAnswer.mockRejectedValue(new Error("offline"));
  open = [row("a", "SQ *CORNER COFFEE")];
  mount();
  await screen.findByText("Always file under Eating out?");
  press(/^File (all|it)/);
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledOnce());
  act(() => h.toast.success.mock.calls[0]?.[1].action.onClick());
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  expect(h.toast.error.mock.lastCall?.[0]).toMatch(/^Couldn’t confirm the undo/);
  expect(h.manageFinanceRule).toHaveBeenLastCalledWith(
    expect.objectContaining({ operation: "remove", ruleId: "rule" }),
  );
});

it("takes back both the answers and the remembered shop on Undo", async () => {
  const undone = new Set<string>();
  h.getFinanceReviewHistoryItem.mockImplementation(async (id: string) => {
    if (undone.has(id)) return { status: "open", revision: "3" };
    const [, input] = h.answerFinanceReview.mock.lastCall ?? [];
    return {
      status: "resolved",
      revision: "2",
      resolution: { ...input.resolution, answer: input.answer },
      resolutionProvenance: {
        actorType: "user",
        undo: { until: new Date(Date.now() + 60_000).toISOString() },
      },
    };
  });
  h.undoFinanceReviewAnswer.mockImplementation(async (id: string) => {
    undone.add(id);
  });
  open = [row("a", "SQ *CORNER COFFEE")];
  mount();
  await screen.findByText("Always file under Eating out?");
  press(/^File (all|it)/);
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledOnce());
  open = [row("a", "SQ *CORNER COFFEE")];
  act(() => h.toast.success.mock.calls[0]?.[1].action.onClick());
  await waitFor(() =>
    expect(h.manageFinanceRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: "remove", ruleId: "rule" }),
    ),
  );
  expect(h.undoFinanceReviewAnswer).toHaveBeenCalledWith("a", { expectedRevision: "2" });
  expect(await screen.findByText("Always file under Eating out?")).toBeTruthy();
});

it("names the shops only for what is still waiting, and leaves out what was put off", async () => {
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-12-17",
    deferred: [
      { workspace: "finances", id: "lamp", revision: "1" },
      // Another workspace's, or an older version, hides nothing here.
      { workspace: "mail", id: "a", revision: "1" },
      { workspace: "finances", id: "b", revision: "0" },
    ],
  });
  mount();
  expect(await screen.findByText("Corner Coffee · 2 charges")).toBeTruthy();
  expect(screen.queryByText(/^Lamp store/)).toBeNull();
});

it("says a yes without a remembered shop only files the charges", async () => {
  h.previewFinanceRule.mockRejectedValue(new Error("offline"));
  open = [row("a", "SQ *CORNER COFFEE")];
  mount();
  await screen.findByText("Always file under Eating out?");
  press(/^File (all|it)/);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "1 charge filed. I’ll ask again about the next one.",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(h.manageFinanceRule).not.toHaveBeenCalled();
});
