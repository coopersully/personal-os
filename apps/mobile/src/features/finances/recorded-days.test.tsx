// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BudgetScope } from "./budget-qualification";
import { ReviewHistory } from "./review-backlog";
import { MailAccountsStep } from "./setup-mail-accounts";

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
vi.mock("expo-router", () => ({ router: { push: vi.fn() }, Stack: { Screen: () => null } }));
vi.mock("sonner-native", () => ({ toast: {} }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/enum-choice", () => ({ EnumChoice: () => null }));
vi.mock("../../components/forms/form-rows", () => ({
  Action: () => null,
  Actions: () => null,
  ToggleRow: () => null,
}));
vi.mock("../../components/forms/section-content", () => ({ PaddedSurfaceRows: () => null }));
vi.mock("../../components/settings-accent", () => ({
  SettingsAccentProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("./ui", () => {
  const Block = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Card: Block,
    Copy: Block,
    FinanceScreen: Block,
    ReadState: Block,
    Section: Block,
    FinanceRow: (row: { title: string; subtitle?: string; value?: string }) => (
      <p>{[row.title, row.subtitle, row.value].filter(Boolean).join(" · ")}</p>
    ),
  };
});
vi.mock("./bank-link", () => ({ useBankLink: () => ({ pending: false, start: vi.fn() }) }));
vi.mock("./plaid-link", () => ({ canLinkBank: () => false }));
vi.mock("./setup-pieces", () => {
  const Block = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Choice: () => null,
    card: () => ({}),
    Hint: Block,
    Lead: Block,
    Page: ({
      children,
      next,
      nextLabel,
    }: PropsWithChildren<{ next: () => void; nextLabel: string }>) => (
      <div>
        {children}
        <button type="button" onClick={next}>
          {nextLabel}
        </button>
      </div>
    ),
  };
});
const h = vi.hoisted(() => ({
  listFinanceAccounts: vi.fn(),
  listFinanceReviewHistory: vi.fn(),
  getFinanceBudgetBaselineQualification: vi.fn(),
  scanFinanceMailAccounts: vi.fn(),
}));
vi.mock("./data", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    useFinance: () => ({ api: h, owner: "owner", timezone: "America/Los_Angeles" }),
    useFinanceRead: (key: string[], read: (api: typeof h) => Promise<unknown>) =>
      useQuery({ queryKey: key, queryFn: () => read(h) }),
  };
});

const show = (page: ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
beforeEach(() => {
  h.listFinanceAccounts.mockResolvedValue({ accounts: [] });
});
afterEach(cleanup);

it("dates a review by the evening it was answered or set aside", async () => {
  const review = { reason: "unusual_amount", status: "resolved", archived: false };
  h.listFinanceReviewHistory.mockResolvedValue({
    items: [
      // 6 PM on December 31, and 4 PM on December 30, in Los Angeles.
      { ...review, id: "a", context: { merchant: "Hardware" }, resolvedAt: "2027-01-01T02:00:00Z" },
      {
        ...review,
        id: "b",
        context: { merchant: "Bakery" },
        resolvedAt: null,
        firstSeenAt: "2026-12-31T00:00:00Z",
      },
    ],
    nextCursor: null,
  });
  show(<ReviewHistory />);
  expect((await screen.findByText(/Hardware/)).textContent).toContain("Dec 31");
  expect(screen.getByText(/Bakery/).textContent).toContain("Dec 30");
});

it("dates a confirmed budget scope and its approval by the evening they happened", async () => {
  h.getFinanceBudgetBaselineQualification.mockResolvedValue({
    state: "qualified",
    qualification: {
      qualificationKind: "retrospective",
      confirmedAt: "2027-01-01T02:00:00Z",
      budgetVersion: 1,
      currency: "USD",
      period: { from: "2026-12-01", through: "2026-12-31", timezone: "America/Los_Angeles" },
      originalApproval: {
        approvedAt: "2026-12-01T03:00:00Z",
        actorId: "owner",
        actorType: "user",
      },
      accountIds: [],
      allocations: [],
    },
  });
  show(<BudgetScope month="2026-12" />);
  expect((await screen.findByText(/Scope confirmed later/)).textContent).toContain(
    "on Dec 31, 2026.",
  );
  expect(screen.getByText(/Original approval/).textContent).toContain("Nov 30, 2026");
});

it("dates the email that mentions an unlinked account by the evening it arrived", async () => {
  h.scanFinanceMailAccounts.mockResolvedValue({
    mailConnected: true,
    finds: [
      {
        id: "find",
        revision: 1,
        institution: "Harbor Bank",
        kind: "savings",
        last4: null,
        sender: "alerts@example.com",
        // 6 PM on December 31 in Los Angeles.
        receivedAt: "2027-01-01T02:00:00.000Z",
        mailAccountId: "mailbox",
        answer: null,
      },
    ],
    scan: null,
    uncheckedMailboxes: [],
  });
  show(<MailAccountsStep common={{} as never} next={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Check Mail" }));
  expect((await screen.findByText(/alerts@example.com/)).textContent).toContain("on Dec 31");
});
