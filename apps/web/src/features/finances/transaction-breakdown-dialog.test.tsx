import { renderWithFeedback as render } from "@/test-utils/feedback";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { vi } from "vitest";
import { api } from "@/api";
import { RecoveryQueue } from "@/components/recovery-request";
import { TransactionBreakdownDialog } from "./transaction-breakdown-dialog.js";

const { getFinanceTransaction, setFinanceTransactionBreakdown } = vi.hoisted(() => ({
  getFinanceTransaction: vi.fn(),
  setFinanceTransactionBreakdown: vi.fn(),
}));
vi.mock("../../api.js", () => ({
  api: {
    setFinanceTransactionBreakdown,
    getFinanceTransaction,
    previewFinanceRule: vi.fn().mockResolvedValue({
      merchant: "cvs",
      matches: 1,
      conflicts: 0,
      category: "Shopping",
      prior: null,
      revision: "a".repeat(64),
      undo: "Remove the rule.",
    }),
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
}));

const id = "11111111-1111-4111-8111-111111111111";
const categoryId = "22222222-2222-4222-8222-222222222222";
const now = "2026-08-21T12:00:00.000Z";
const transaction = {
  currencyCode: "USD",
  amount: 310,
  category: "Shopping",
  categoryId,
  id,
  merchant: "CVS",
  updatedAt: now,
} as FinanceTransaction;
const categories = [
  { id: categoryId, name: "Shopping" },
  { id: "33333333-3333-4333-8333-333333333333", name: "Medical" },
] as FinanceCategory[];

it.each(["Cancel", "Close"])(
  "releases the editor when %s and resizing interrupt its exit animation",
  async (controlName) => {
    const originalMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const originalCss = globalThis.CSS;
    const listeners = new Set<() => void>();
    let width = 390;
    let cleanupView: (() => void) | undefined;
    let cleanupStyles: (() => void) | undefined;
    try {
      Object.defineProperty(window, "innerWidth", { configurable: true, get: () => width });
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: (media: string) => ({
          media,
          get matches() {
            return media === "(max-width: 767px)" && width < 768;
          },
          addEventListener: (_event: string, listener: () => void) => listeners.add(listener),
          removeEventListener: (_event: string, listener: () => void) => listeners.delete(listener),
        }),
      });
      // Browser computed styles are live. JSDOM does not run Vaul's exit animation or
      // emit animationcancel when the desktop presentation removes that animation.
      const computed = window.getComputedStyle.bind(window);
      const styles = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
        const value = computed(element, pseudo);
        if (element.hasAttribute("data-finance-dialog"))
          Object.defineProperty(value, "animationName", {
            get: () =>
              element.getAttribute("data-presentation") === "dialog"
                ? "none"
                : element.getAttribute("data-state") === "open"
                  ? "slideFromBottom"
                  : "slideToBottom",
          });
        return value;
      });
      cleanupStyles = () => styles.mockRestore();
      vi.stubGlobal("CSS", { ...originalCss, escape: (value: string) => value });
      const client = new QueryClient();
      function Editor() {
        const [selected, setSelected] = useState<FinanceTransaction | null>(transaction);
        return (
          <QueryClientProvider client={client}>
            <button type="button" onClick={() => setSelected(transaction)}>
              Open breakdown
            </button>
            <TransactionBreakdownDialog
              categories={categories}
              open={selected !== null}
              onOpenChange={(open) => {
                if (!open) setSelected(null);
              }}
              transaction={selected}
            />
          </QueryClientProvider>
        );
      }
      const view = render(<Editor />);
      cleanupView = () => view.unmount();
      const dialog = await screen.findByRole("dialog");
      await waitFor(() => expect(dialog).toHaveAttribute("data-presentation", "drawer"));
      fireEvent.animationStart(dialog, { animationName: "slideFromBottom" });
      const cancel = screen.getByRole("button", { name: controlName });
      cancel.focus();
      await userEvent.keyboard("{Enter}");
      // Dismissal releases the modal before an orientation change can cancel its
      // exit animation; it must not depend on the primitive's animation cleanup.
      expect(dialog).not.toBeInTheDocument();
      act(() => {
        width = 1280;
        for (const listener of listeners) listener();
      });
      const cancelled = new Event("animationcancel", { bubbles: true });
      Object.defineProperty(cancelled, "animationName", { value: "slideToBottom" });
      fireEvent(dialog, cancelled);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(document.body.style.pointerEvents).not.toBe("none");
      expect(setFinanceTransactionBreakdown).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Open breakdown" }));
      expect(await screen.findByRole("dialog", { name: "Split CVS" })).toBeVisible();
      expect(screen.queryByText(/over-assigned/)).not.toBeInTheDocument();
    } finally {
      cleanupView?.();
      cleanupStyles?.();
      vi.unstubAllGlobals();
      if (originalMedia) Object.defineProperty(window, "matchMedia", originalMedia);
      if (originalWidth) Object.defineProperty(window, "innerWidth", originalWidth);
    }
  },
);

it("reopens saved allocations in their order without replacing their categories or treatment", async () => {
  const saved = {
    ...transaction,
    categoryId: null,
    allocations: [
      {
        id: "second",
        allocationOrder: 1,
        amount: 220,
        categoryId: categories[1]?.id,
        state: "active",
        treatment: "reimbursable",
        rationale: "Roommate's items.",
      },
      {
        id: "obsolete",
        allocationOrder: 0,
        amount: 310,
        categoryId,
        state: "invalidated",
        treatment: "personal",
        rationale: "Old classification.",
      },
      {
        id: "first",
        allocationOrder: 0,
        amount: 90,
        categoryId,
        state: "active",
        treatment: "personal",
        rationale: "Receipt: personal items.",
      },
    ],
  } as FinanceTransaction;
  setFinanceTransactionBreakdown.mockResolvedValue(saved);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["finance-transaction", id], saved);
  render(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={saved}
      />
    </QueryClientProvider>,
  );
  expect(
    (await screen.findAllByLabelText("Amount")).map((field) => (field as HTMLInputElement).value),
  ).toEqual(["90.00", "220.00"]);
  expect(
    screen.getAllByLabelText("Category").map((field) => (field as HTMLSelectElement).value),
  ).toEqual([categoryId, categories[1]?.id]);
  expect(
    screen.getAllByLabelText("Treatment").map((field) => (field as HTMLSelectElement).value),
  ).toEqual(["personal", "reimbursable"]);
  expect(screen.getByRole("switch", { name: /Use for future purchases/ })).not.toBeChecked();
  expect(screen.getByText("Every cent assigned")).toBeVisible();
  expect(setFinanceTransactionBreakdown).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Save breakdown" }));
  await waitFor(() =>
    expect(setFinanceTransactionBreakdown).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        allocations: [
          { amount: 90, categoryId, rationale: "Receipt: personal items.", treatment: "personal" },
          {
            amount: 220,
            categoryId: categories[1]?.id,
            rationale: "Roommate's items.",
            treatment: "reimbursable",
          },
        ],
        expectedTransactionUpdatedAt: now,
        futureRule: null,
      }),
    ),
  );
  await waitFor(() =>
    expect(client.getQueryState(["finance-transaction", id])?.isInvalidated).toBe(true),
  );
});

it.each([null, "", "   "])("uses a valid default for saved rationale %j", async (rationale) => {
  setFinanceTransactionBreakdown.mockClear();
  const saved = {
    ...transaction,
    allocations: [
      {
        id: "saved",
        allocationOrder: 0,
        amount: 310,
        categoryId,
        state: "active",
        treatment: "personal",
        rationale,
      },
    ],
  } as FinanceTransaction;
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={saved}
      />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: "Save breakdown" }));
  await waitFor(() =>
    expect(setFinanceTransactionBreakdown).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        allocations: [
          expect.objectContaining({ rationale: "User-entered transaction breakdown." }),
        ],
      }),
    ),
  );
});

it("loads the latest saved allocation when reopened and keeps edits during category refresh", async () => {
  setFinanceTransactionBreakdown.mockClear();
  const saved = {
    ...transaction,
    allocations: [
      {
        id: "saved",
        allocationOrder: 0,
        amount: 310,
        categoryId,
        state: "active",
        treatment: "personal",
        rationale: "Confirmed receipt.",
      },
    ],
  } as FinanceTransaction;
  const client = new QueryClient();
  const view = (open: boolean, current = saved, choices = categories) => (
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={choices}
        onOpenChange={vi.fn()}
        open={open}
        transaction={current}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view(true));
  const amount = await screen.findByLabelText("Amount");
  await userEvent.clear(amount);
  await userEvent.type(amount, "300");
  rerender(view(true, saved, [...categories]));
  expect(screen.getByLabelText("Amount")).toHaveValue("300");
  const updated = {
    ...saved,
    updatedAt: "2026-08-22T12:00:00.000Z",
    allocations: [
      {
        ...saved.allocations?.[0],
        amount: 310,
        categoryId: categories[1]?.id,
        treatment: "reimbursable",
      },
    ],
  } as FinanceTransaction;
  rerender(view(true, updated));
  expect(screen.getByLabelText("Amount")).toHaveValue("300");
  await userEvent.clear(screen.getByLabelText("Amount"));
  await userEvent.type(screen.getByLabelText("Amount"), "310");
  await userEvent.click(screen.getByRole("button", { name: "Save breakdown" }));
  await waitFor(() =>
    expect(setFinanceTransactionBreakdown).toHaveBeenLastCalledWith(
      id,
      expect.objectContaining({ expectedTransactionUpdatedAt: now }),
    ),
  );
  rerender(view(false));
  rerender(view(true, updated));
  expect(await screen.findByLabelText("Amount")).toHaveValue("310.00");
  expect(screen.getByLabelText("Category")).toHaveValue(categories[1]?.id);
  expect(screen.getByLabelText("Treatment")).toHaveValue("reimbursable");
});

it("requires every cent and saves a mixed CVS breakdown without a future rule", async () => {
  setFinanceTransactionBreakdown.mockResolvedValue(transaction);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={transaction}
      />
    </QueryClientProvider>,
  );
  const browser = userEvent.setup();
  const amounts = await screen.findAllByLabelText("Amount");
  await browser.clear(amounts[0] as HTMLInputElement);
  await browser.type(amounts[0] as HTMLInputElement, "90");
  expect(screen.getByText("$220.00 left to assign")).toBeInTheDocument();
  await browser.type(amounts[1] as HTMLInputElement, "220");
  expect(screen.getByText("Every cent assigned")).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: /Use for future purchases/ })).toBeDisabled();
  await browser.click(screen.getByRole("button", { name: "Save breakdown" }));
  await waitFor(() =>
    expect(setFinanceTransactionBreakdown).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        allocations: [
          expect.objectContaining({ amount: 90, treatment: "personal" }),
          expect.objectContaining({ amount: 220, treatment: "reimbursable" }),
        ],
        expectedTransactionUpdatedAt: now,
        futureRule: null,
      }),
    ),
  );
});

it("handles an absent transaction and category without inventing a valid split", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { rerender } = render(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog categories={[]} onOpenChange={vi.fn()} open transaction={null} />
    </QueryClientProvider>,
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  rerender(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={[]}
        onOpenChange={vi.fn()}
        open
        transaction={{ ...transaction, categoryId: null }}
      />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("button", { name: "Save breakdown" })).toBeDisabled();
});

it("saves a single-category future rule and keeps a failed save recoverable", async () => {
  let rejectSave: ((error: Error) => void) | undefined;
  setFinanceTransactionBreakdown.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectSave = reject;
      }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={transaction}
      />
    </QueryClientProvider>,
  );
  const browser = userEvent.setup();
  await browser.click(await screen.findByRole("button", { name: "Remove allocation 2" }));
  const future = screen.getByRole("switch", { name: /Use for future purchases/ });
  expect(future).toBeEnabled();
  await browser.click(future);
  expect(await screen.findByText(/Use Shopping for future/)).toBeVisible();
  await browser.click(screen.getByRole("button", { name: "Save breakdown" }));
  expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
  expect(setFinanceTransactionBreakdown).toHaveBeenCalledWith(
    id,
    expect.objectContaining({
      futureRule: expect.objectContaining({ categoryId, rulePreviewRevision: "a".repeat(64) }),
    }),
  );
  rejectSave?.(new Error("Breakdown save failed"));
  const failure = await screen.findByText(
    /Couldn’t confirm whether we could save this transaction breakdown/,
  );
  expect(failure).toBeVisible();
  expect(failure.closest("[data-sonner-toast]")).not.toBeNull();
  expect(
    within(screen.getByRole("dialog")).queryByText(
      /Couldn’t confirm whether we could save this transaction breakdown/,
    ),
  ).not.toBeInTheDocument();
});

it("does not round sub-cent amounts into a saveable split", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={transaction}
      />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const amounts = await screen.findAllByLabelText("Amount");
  await user.clear(amounts[0] as HTMLInputElement);
  await user.type(amounts[0] as HTMLInputElement, "310.001");
  expect(screen.getByRole("button", { name: "Save breakdown" })).toBeDisabled();
});

it("flags over-assignment and duplicate rows, then saves edited categories and treatments", async () => {
  setFinanceTransactionBreakdown.mockResolvedValue(transaction);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={transaction}
      />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const amounts = await screen.findAllByLabelText("Amount");
  await user.type(amounts[1] as HTMLInputElement, "10");
  expect(screen.getByText("$10.00 over-assigned")).toBeInTheDocument();
  await user.clear(amounts[0] as HTMLInputElement);
  await user.type(amounts[0] as HTMLInputElement, "300");
  const treatments = screen.getAllByLabelText("Treatment");
  await user.selectOptions(treatments[1] as HTMLSelectElement, "personal");
  expect(
    screen.getByText("Combine rows that use the same category and treatment."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save breakdown" })).toBeDisabled();
  const categoryFields = screen.getAllByLabelText("Category");
  await user.selectOptions(categoryFields[1] as HTMLSelectElement, "Medical");
  expect(
    screen.getByText("The personal total will update immediately after this saves."),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Add split" }));
  expect(screen.getAllByLabelText("Amount")).toHaveLength(3);
  expect((screen.getAllByLabelText("Category")[2] as HTMLSelectElement).value).toBe(categoryId);
  await user.click(screen.getByRole("button", { name: "Save breakdown" }));
  await waitFor(() =>
    expect(setFinanceTransactionBreakdown).toHaveBeenCalledWith(
      id,
      expect.objectContaining({
        allocations: [
          expect.objectContaining({ amount: 300, categoryId, treatment: "personal" }),
          expect.objectContaining({
            amount: 10,
            categoryId: "33333333-3333-4333-8333-333333333333",
            treatment: "personal",
          }),
        ],
      }),
    ),
  );
});

it("keeps split rows across a revision conflict and reconciles the reviewed total before resaving", async () => {
  const onOpenChange = vi.fn();
  const initial = { ...transaction, editRevision: "a".repeat(64) };
  const latest = {
    ...initial,
    date: "2026-08-21",
    amount: 320,
    editRevision: "b".repeat(64),
    updatedAt: "2026-08-22T12:00:00.000Z",
    allocations: [
      {
        id: "other",
        categoryId: categories[1]?.id,
        amount: 320,
        treatment: "personal",
        state: "active",
      },
    ],
  };
  setFinanceTransactionBreakdown
    .mockReset()
    .mockRejectedValueOnce(
      new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
    )
    .mockResolvedValueOnce(latest);
  getFinanceTransaction.mockResolvedValue({ data: latest });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RecoveryQueue>
        <TransactionBreakdownDialog
          categories={categories}
          onOpenChange={onOpenChange}
          open
          transaction={initial}
        />
      </RecoveryQueue>
    </QueryClientProvider>,
  );
  const [first, second] = screen.getAllByLabelText("Amount") as [
    HTMLInputElement,
    HTMLInputElement,
  ];
  fireEvent.change(first, { target: { value: "90" } });
  fireEvent.change(second, { target: { value: "220" } });
  const save = screen.getByRole("button", { name: "Save breakdown" });
  await userEvent.click(save);
  expect(await screen.findByText("Medical · 320.00 · Mine")).toBeVisible();
  expect(screen.getByText(/Shopping · 220.00 · Reimbursable/)).toBeVisible();
  expect(save).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Keep my edits on this version" }));
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(setFinanceTransactionBreakdown).toHaveBeenCalledOnce();
  expect(first).toHaveValue("90.00");
  expect(second).toHaveValue("220.00");
  expect(save).toBeDisabled();
  expect(screen.getByText("$10.00 left to assign")).toBeVisible();
  fireEvent.change(first, { target: { value: "100" } });
  await userEvent.click(save);
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  const success = await screen.findByText("Breakdown saved");
  expect(success.closest("[data-sonner-toast]")).not.toBeNull();
  expect(within(screen.getByRole("dialog")).queryByText("Breakdown saved")).not.toBeInTheDocument();
  expect(setFinanceTransactionBreakdown).toHaveBeenLastCalledWith(
    id,
    expect.objectContaining({
      allocations: [
        expect.objectContaining({ categoryId, amount: 100, treatment: "personal" }),
        expect.objectContaining({ categoryId, amount: 220, treatment: "reimbursable" }),
      ],
      expectedEditRevision: latest.editRevision,
      expectedTransactionUpdatedAt: latest.updatedAt,
    }),
  );
});

it("requires a renewed rule preview after a conflict even when the transaction is unchanged", async () => {
  const record = { ...transaction, editRevision: "c".repeat(64) };
  getFinanceTransaction.mockResolvedValue({ data: record });
  setFinanceTransactionBreakdown
    .mockReset()
    .mockRejectedValueOnce(
      new ApiClientError({ status: 409, code: "conflict", message: "Preview the rule again." }),
    )
    .mockResolvedValueOnce(record);
  const onOpenChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={onOpenChange}
        open
        transaction={record}
      />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Remove allocation 2" }));
  fireEvent.click(screen.getByRole("switch", { name: /Use for future purchases/ }));
  expect(await screen.findByText(/1 past matches/)).toBeVisible();
  const preview = vi.mocked(api.previewFinanceRule);
  let finish!: () => void;
  preview.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({
            merchant: "cvs",
            category: "Shopping",
            matches: 3,
            conflicts: 1,
            prior: null,
            revision: "b".repeat(64),
            undo: "Remove the rule.",
          });
      }),
  );
  const save = screen.getByRole("button", { name: "Save breakdown" });
  fireEvent.click(save);
  await waitFor(() => expect(finish).toBeDefined());
  expect(save).toBeDisabled();
  expect(screen.queryByText(/1 past matches/)).not.toBeInTheDocument();
  expect(setFinanceTransactionBreakdown.mock.calls[0]?.[1].futureRule.rulePreviewRevision).toBe(
    "a".repeat(64),
  );
  await act(async () => finish());
  expect(await screen.findByText(/3 past matches/)).toBeVisible();
  await waitFor(() => expect(save).toBeEnabled());
  expect(screen.queryByText("Review transaction changes")).not.toBeInTheDocument();
  expect(setFinanceTransactionBreakdown).toHaveBeenCalledOnce();
  fireEvent.click(save);
  await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expect(setFinanceTransactionBreakdown).toHaveBeenLastCalledWith(
    id,
    expect.objectContaining({
      expectedEditRevision: record.editRevision,
      expectedTransactionUpdatedAt: record.updatedAt,
      futureRule: expect.objectContaining({ categoryId, rulePreviewRevision: "b".repeat(64) }),
    }),
  );
});

it("labels both allocations, the remainder and overage in the posting's currency", async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TransactionBreakdownDialog
        categories={categories}
        onOpenChange={vi.fn()}
        open
        transaction={{ ...transaction, currencyCode: "EUR", amount: 50 }}
      />
    </QueryClientProvider>,
  );
  const [first] = screen.getAllByLabelText("Amount");
  if (!first) throw new Error("Missing allocation");
  expect(screen.getAllByText("€")).toHaveLength(2);
  fireEvent.change(first, { target: { value: "30" } });
  expect(screen.getByText("€20.00 left to assign")).toBeVisible();
  fireEvent.change(first, { target: { value: "60" } });
  expect(screen.getByText("€10.00 over-assigned")).toBeVisible();
  expect(screen.getByRole("dialog").textContent).not.toContain("$");
});
