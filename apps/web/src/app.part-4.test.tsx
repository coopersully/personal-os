// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  capacity,
  completeFinancePlan,
  configureFinanceWorkspace,
  expectNoInlineResult,
  financeEnvelope,
  findToast,
  id,
  mocks,
  now,
  nullColorCalendar,
  readRecovery,
  recoverRead,
  secondId,
  setup,
  task,
  thirdId,
  user,
} from "./app.test-support.js";

describe("Personal OS web app", () => {
  it("does not advertise placeholder automation routines in Settings", async () => {
    const view = setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).queryByRole("link", { name: "Automations" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("edits setup preferences without reopening onboarding and can view the guided experience", async () => {
    const browser = userEvent.setup();
    sessionStorage.removeItem(`nohmi.setup-replay.${user.id}`);
    const view = setup("/settings?page=profile&subpage=setup");
    expect(await screen.findByRole("heading", { name: "Setup", level: 1 })).toBeInTheDocument();
    const tasks = screen.getByRole("switch", { name: "Tasks" });
    await browser.click(tasks);
    expect(
      screen.queryByRole("button", { name: "Save setup preferences" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "preferences",
          selectedWorkspaces: user.setup.selectedWorkspaces.includes("tasks")
            ? user.setup.selectedWorkspaces.filter((workspace) => workspace !== "tasks")
            : [...user.setup.selectedWorkspaces, "tasks"],
        }),
      ),
    );
    expect(view.location.value).toBe("/settings?page=profile&subpage=setup");
    await browser.click(screen.getByRole("link", { name: "View setup experience" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: /What should nohmi help with/ }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "exit setup" }));
    expect(await screen.findByRole("heading", { name: "Setup", level: 1 })).toBeInTheDocument();
    expect(
      mocks.updateAccountSetup.mock.calls.every(([input]) => input.action === "preferences"),
    ).toBe(true);
    expect(sessionStorage.getItem(`nohmi.setup-replay.${user.id}`)).toBeNull();
  });

  it("presents Settings as a neutral utility destination in the shared shell", async () => {
    const view = setup("/settings?page=security");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });

    // Settings shares the workspace title and search header.
    expect(screen.getByRole("navigation", { name: "Top navigation" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Security & Access", level: 1 }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("searchbox", {
        name: "Search settings",
      }),
    ).toBeInTheDocument();
    // Account utilities stay neutral and are selected separately from workspaces.
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("heading", { name: "Test User" })).not.toBeInTheDocument();
    expect(within(sidebar).queryByRole("button", { name: "Account menu" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Security & Access" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    view.unmount();
  });

  it("returns from Settings through the workspace rail", async () => {
    const view = setup("/settings?page=security");
    const browser = userEvent.setup();

    await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Mail",
      }),
    );
    expect(await screen.findByRole("heading", { name: "Mail" })).toBeInTheDocument();

    view.unmount();
  });

  it("prioritizes Finance metrics and proposals without duplicating Reviews", async () => {
    configureFinanceWorkspace();
    const view = setup("/finances");
    const position = await screen.findByRole(
      "region",
      { name: "Finance key metrics" },
      { timeout: 10_000 },
    );
    expect(within(position).getByText("$250.00")).toBeInTheDocument();
    expect(within(position).getByText("$42.50")).toBeInTheDocument();
    expect(within(position).getByText("$300.00")).toBeInTheDocument();
    expect(await screen.findByText("proposed", { exact: true })).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Outstanding finance items" }),
    ).not.toBeInTheDocument();
    const sidebar = screen.getByRole("complementary", { name: "Finances Sidebar" });
    expect(within(sidebar).queryByRole("link", { name: "Review 1" })).not.toBeInTheDocument();
    for (const label of ["Overview", "Transactions", "Budget", "Cash flow", "Wealth", "Accounts"])
      expect(within(sidebar).getByRole("link", { name: label })).toBeInTheDocument();
    expect(mocks.getFinanceBudgetPace).not.toHaveBeenCalled();
    view.unmount();
  });

  it("keeps missing Finance values unavailable and links an absent complete plan to creation", async () => {
    const view = setup("/finances");
    const position = await screen.findByRole("region", { name: "Finance key metrics" });
    expect(within(position).getAllByText("Unavailable")).toHaveLength(3);
    expect(await screen.findByText("No plan yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create plan" })).toHaveAttribute(
      "href",
      "/finances/plan",
    );
    view.unmount();
  });

  it("opens exact Finance review history from the routed shared flow without pending work", async () => {
    const historyId = secondId;
    const summary = {
      id: historyId,
      prompt: "What was this purchase?",
      firstSeenAt: now,
      reason: "category_ambiguity",
      resolvedAt: now,
      status: "resolved",
      context: {
        accountId: id,
        accountName: "Checking",
        institution: "Example Bank",
        merchant: "Cafe Example",
        date: "2026-07-12",
        amount: 42,
        currencyCode: "USD",
        direction: "expense",
        pending: false,
      },
    };
    mocks.listFinanceReviewHistory.mockResolvedValue({ items: [summary], nextCursor: null });
    mocks.getFinanceReviewHistoryItem.mockResolvedValue({
      ...summary,
      archived: true,
      transactionId: id,
      resolution: { type: "dismiss", answer: "Personal meal" },
      evidence: { receipt: "Cafe Example" },
      retainedQuestions: [],
      retainedAnswers: [{ id, text: "Personal meal" }],
    });
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    expect(view.location.value).toBe("/finances?review=open");
    await browser.click(screen.getByRole("button", { name: "Finance review history" }));
    expect(await screen.findByRole("heading", { name: "Review history" })).toBeInTheDocument();
    expect(mocks.listFinanceReviewHistory).toHaveBeenCalledWith({ limit: 20 });
    await browser.click(screen.getByRole("button", { name: "View evidence for Cafe Example" }));
    expect(mocks.getFinanceReviewHistoryItem).toHaveBeenCalledWith(historyId);
    expect(await screen.findAllByText("Recorded answer: Personal meal")).toHaveLength(2);
    expect(screen.getByText(/Source removed. This review is retained/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open transaction" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("keeps Finance review history available when current work cannot load", async () => {
    mocks.listAgentAccessWorkItems.mockRejectedValue(new Error("Current reviews unavailable"));
    mocks.listFinanceReviewHistory.mockResolvedValue({
      items: [
        {
          id: secondId,
          firstSeenAt: now,
          reason: "category_ambiguity",
          resolvedAt: now,
          status: "resolved",
          context: { merchant: "Cafe Example" },
        },
      ],
      nextCursor: null,
    });
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    await readRecovery();
    mocks.listAgentAccessWorkItems.mockResolvedValue({
      items: [],
      nextCursor: null,
      summary: { byDomain: {} },
      unavailableDomains: [],
    });
    await recoverRead();
    await browser.click(screen.getByRole("button", { name: "Finance review history" }));
    expect(await screen.findByText("Cafe Example")).toBeInTheDocument();
    expect(mocks.listFinanceReviewHistory).toHaveBeenCalledWith({ limit: 20 });
    view.unmount();
  });

  it("answers the canonical Finance question and opens its exact transaction evidence", async () => {
    configureFinanceWorkspace();
    mocks.answerFinanceReview.mockResolvedValue(
      financeEnvelope([], "Your Finance Inbox is clear."),
    );
    mocks.listAgentAccessWorkItems.mockImplementation(async () => ({
      items: mocks.answerFinanceReview.mock.calls.length
        ? []
        : [
            {
              id: `finance-review:${secondId}`,
              domain: "finances",
              title: "Purchase decision",
              summary: "Review this purchase",
              preview: [],
              kind: "review",
              action: { to: `/finances/review?item=${secondId}` },
            },
          ],
      nextCursor: null,
      unavailableDomains: [],
      summary: { byDomain: { finances: 1 } },
    }));
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    await screen.findByRole("heading", { name: "What did this purchase represent?" });
    expect(await screen.findByRole("link", { name: "Unfamiliar charge" })).toHaveAttribute(
      "href",
      `/finances/transactions?transactionId=${id}`,
    );
    await browser.selectOptions(screen.getByLabelText("Resolution"), "classify_transaction");
    await browser.type(screen.getByRole("combobox", { name: "Category" }), "Living expenses");
    await browser.keyboard("{Enter}");
    await browser.type(screen.getByLabelText("Your answer"), "Household supplies");
    await browser.click(screen.getByRole("button", { name: "Save answer" }));
    expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
      secondId,
      expect.objectContaining({
        answer: "Household supplies",
        idempotencyKey: expect.any(String),
        resolution: { categoryId: id, meaning: "Household supplies", type: "classify_transaction" },
      }),
    );
    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(
      within(screen.getByRole("complementary", { name: "Finances Sidebar" })).getByRole("link", {
        name: "Transactions",
      }),
    );
    const table = await screen.findByRole("table", { name: "Transactions" });
    expect(table).toHaveTextContent("Cafe");
    await browser.click(screen.getByRole("button", { name: "Sort by amount" }));
    await waitFor(() =>
      expect(mocks.listFinanceTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: "amount" }),
      ),
    );
    await browser.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(mocks.listFinanceTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ cursor: "finance-page-2" }),
      ),
    );
    view.unmount();
  }, 10_000);

  it("connects Finance accounts and keeps legacy CSV import reachable", async () => {
    configureFinanceWorkspace();
    const browser = userEvent.setup();
    const view = setup("/finances/accounts");
    expect(
      await screen.findByRole("table", { name: "Accounts" }, { timeout: 5_000 }),
    ).toHaveTextContent("Checking");
    await browser.click(screen.getByRole("button", { name: "Add account" }));
    await browser.click(screen.getByRole("button", { name: "Connect bank" }));
    await waitFor(() => expect(mocks.plaidLink.open).toHaveBeenCalled());
    act(() => mocks.plaidLink.onSuccess?.("public-token"));
    await waitFor(() =>
      expect(mocks.exchangePlaidToken).toHaveBeenCalledWith({
        intentId: "test-intent",
        institution: null,
        metadata: { institutionId: null, accounts: [] },
        publicToken: "public-token",
      }),
    );
    await browser.click(screen.getByRole("link", { name: "Import records" }));
    expect(await screen.findByRole("dialog", { name: "Import transactions" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Export provider"), "paypal");
    await browser.selectOptions(screen.getByLabelText("Destination account"), secondId);
    const csvFile = new File(["Date,Amount\n2026-07-13,10"], "paypal-history.csv", {
      type: "text/csv",
    });
    Object.defineProperty(csvFile, "text", { value: async () => "Date,Amount\n2026-07-13,10" });
    fireEvent.change(screen.getByLabelText("CSV export"), { target: { files: [csvFile] } });
    await screen.findByText("paypal-history.csv");
    await screen.findByText(/1 new · 0 duplicates/);
    await browser.click(screen.getByRole("button", { name: "Import CSV" }));
    await waitFor(() =>
      expect(mocks.importFinanceCsv).toHaveBeenCalledWith({
        accountId: secondId,
        csv: "Date,Amount\n2026-07-13,10",
        previewRevision: "a".repeat(64),
        provider: "paypal",
      }),
    );
    expect(await screen.findByText("Imported 1 transaction. Skipped 0.")).toBeInTheDocument();
    view.unmount();
  }, 10_000);

  it("keeps the Accounts page usable when a repair status cannot load", async () => {
    configureFinanceWorkspace();
    mocks.getLatestFinanceAccountRepair.mockRejectedValue(new Error("offline"));
    const view = setup("/finances/accounts");
    expect(
      await screen.findByRole("table", { name: "Accounts" }, { timeout: 5_000 }),
    ).toHaveTextContent("Checking");
    await waitFor(() => expect(mocks.getLatestFinanceAccountRepair).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Add account" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Account repairs" })).toBeNull();
    view.unmount();
  });

  it("retains manual Finance transaction entry from the ledger", async () => {
    configureFinanceWorkspace();
    const overview = await mocks.getFinanceOverview();
    mocks.getFinanceOverview.mockResolvedValue({
      ...overview,
      accounts: [{ ...overview.accounts[0], provider: "manual", status: "manual" }],
    });
    const browser = userEvent.setup();
    const view = setup("/finances/transactions");
    await screen.findByRole("table", { name: "Transactions" }, { timeout: 5_000 });
    await browser.click(screen.getByRole("button", { name: "Add in Transactions" }));
    await browser.click(screen.getByRole("menuitem", { name: "Add transaction" }));
    await browser.selectOptions(
      screen.getByLabelText("Account", { selector: "#finance-account-select" }),
      id,
    );
    await browser.type(screen.getByLabelText("Merchant"), "Bookstore");
    await browser.click(await screen.findByRole("option", { name: "Add “Bookstore”" }));
    await browser.type(screen.getByLabelText("Amount"), "19.25");
    await browser.type(screen.getByLabelText("Category (optional)"), "Books");
    await browser.click(await screen.findByRole("option", { name: /Books/ }));
    await browser.click(
      within(screen.getByRole("dialog", { name: "Add a transaction" })).getByRole("button", {
        name: "Add transaction",
      }),
    );
    await waitFor(() =>
      expect(mocks.createFinanceTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: id,
          amount: 19.25,
          category: "Books",
          merchant: "Bookstore",
        }),
      ),
    );
    view.unmount();
  }, 10_000);

  it("opens a complete Finance plan from the legacy budgets route and approves its exact version", async () => {
    configureFinanceWorkspace();
    mocks.approveFinanceBudget.mockImplementation(async () => {
      const active = financeEnvelope({
        ...completeFinancePlan(),
        status: "active",
        approvedAt: now,
      });
      mocks.getFinanceBudget.mockResolvedValue(active);
      mocks.getCanonicalFinanceBudgetStatus.mockResolvedValue(active);
      return active;
    });
    const browser = userEvent.setup();
    const view = setup("/finances/budgets");
    await waitFor(() => expect(view.location.value).toBe("/finances/plan"), { timeout: 5_000 });
    expect(await screen.findByText("Monthly pay")).toBeInTheDocument();
    expect(screen.getByText("Emergency reserve")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /assumptions · Show details/ }));
    expect(screen.getByText("Income needs reconfirmation next month.")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Approve version 4" }));
    await waitFor(() =>
      expect(mocks.approveFinanceBudget).toHaveBeenCalledWith({
        approvalSource: "user_instruction",
        budgetVersionId: thirdId,
        expectedProfileVersionId: null,
        expectedVersion: 4,
        idempotencyKey: expect.any(String),
      }),
    );
    view.unmount();
  });

  it("opens the editable Financial profile without starting a guided setup mutation", async () => {
    const view = setup("/finances/setup");
    expect(await screen.findByRole("heading", { name: "Financial profile" })).toBeInTheDocument();
    expect(mocks.setupFinances).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Start or resume setup" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("renders the empty Finance Spending selection after loading", async () => {
    // Keep cold transformation of the lazy workspace outside the query assertion's deadline.
    await import("./features/finances/workspace-page.js");
    configureFinanceWorkspace();
    setup("/finances/spending");
    expect(
      await screen.findByText("No spending in this selection", {}, { timeout: 10_000 }),
    ).toBeVisible();
  }, 15_000);

  it("shows each Finance page name at the start of the top navigation", async () => {
    configureFinanceWorkspace();
    for (const [path, title] of [
      ["/finances", "Overview"],
      ["/finances/spending", "Spending"],
      ["/finances/plan", "Budget"],
      ["/finances/accounts", "Accounts"],
      ["/finances/cashflow", "Cash flow"],
      ["/finances/wealth", "Wealth"],
    ] as const) {
      const view = setup(path);
      const header = await screen.findByRole("navigation", { name: "Top navigation" });
      const titleElement = within(header).getByText(title, { exact: true });
      expect(titleElement).toBeVisible();
      expect(header.querySelector('[data-slot="workspace-app-bar-title"]')).toContainElement(
        titleElement,
      );
      view.unmount();
    }
  });

  it("renders Finance destinations and subscriptions through their owning workspace views", async () => {
    configureFinanceWorkspace();
    for (const [path, title] of [
      ["/finances/cashflow", "Cash flow"],
      ["/finances/wealth", "Wealth"],
      ["/finances/accounts", "Accounts"],
      ["/finances/health", "Transactions"],
      ["/finances/subscriptions", "Cash flow"],
    ] as const) {
      const view = setup(path);
      const sidebar = await screen.findByRole("complementary", { name: "Finances Sidebar" });
      expect(within(sidebar).queryByText("Finances")).toBeNull();
      const header = screen.getByRole("navigation", { name: "Top navigation" });
      expect(within(header).getByRole("link", { name: "Finances" })).toHaveAttribute(
        "href",
        "/finances",
      );
      await waitFor(() =>
        expect(within(sidebar).getByRole("link", { name: title })).toHaveAttribute(
          "aria-current",
          "page",
        ),
      );
      if (path === "/finances/wealth")
        expect(
          await screen.findByRole("region", { name: "Ownership-qualified wealth" }),
        ).toBeInTheDocument();
      if (path === "/finances/subscriptions")
        expect(await screen.findByRole("button", { name: "Cash flow view" })).toBeInTheDocument();
      view.unmount();
    }
  });

  it("moves the legacy financial profile route into Finance settings", async () => {
    configureFinanceWorkspace();
    const view = setup("/finances/profile");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=finances#guidance"));
    expect(await screen.findByRole("heading", { name: "Finances", level: 1 })).toBeVisible();
    expect(screen.getByText("Agent guidance")).toBeVisible();
    expect(await screen.findByText("Portal controls")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Financial profile" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("activates a Finance guidance draft only through the signed-in Finance surface", async () => {
    configureFinanceWorkspace();
    const draft = {
      categories: [],
      createdAt: now,
      domain: "finances" as const,
      id,
      instructions: ["Never infer permanent merchant rules."],
      objective: "Keep financial review trustworthy.",
      preferences: { reviewCadence: "weekly" },
      sourceContexts: [
        {
          notes: null,
          purpose: "Bills and daily spending",
          sourceId: id,
          sourceLabel: "Checking",
        },
      ],
      status: "draft" as const,
      summary: "Review weekly and keep uncertain transfers visible.",
      updatedAt: now,
      version: 1,
    };
    mocks.getDomainProfile.mockResolvedValue(draft);
    mocks.upsertDomainProfile.mockResolvedValue({ ...draft, status: "active", version: 2 });
    mocks.getFinanceGuidedSetup.mockResolvedValue({
      ...(await mocks.getFinanceGuidedSetup()),
      guidance: {
        approvedProfile: null,
        draftNotice:
          "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
        draftProposal: draft,
      },
    });

    const view = setup("/settings?page=finances");
    const invalidateQueries = vi.spyOn(view.queryClient, "invalidateQueries");
    expect(await screen.findByText(draft.objective)).toBeVisible();
    expect(screen.getByText(draft.summary)).toBeVisible();
    expect(screen.getByText(draft.instructions[0] ?? "")).toBeVisible();
    expect(screen.getByText("Checking — Bills and daily spending")).toBeVisible();
    expect(screen.getByText("reviewCadence: weekly")).toBeVisible();
    // This full settings surface contains many controls; target the unique button text
    // without recomputing accessible names for every control in the app shell.
    const activate = screen.getByText("Activate guidance", { selector: "button", exact: true });
    expect(activate).toHaveAccessibleName("Activate guidance");
    expect(mocks.upsertDomainProfile).not.toHaveBeenCalled();
    let observedActivation = false;
    // Start before the real click so this observation must await the exact mutation.
    // Mock arguments do not need React's DOM settling wrapper.
    const activationPayload = vi.waitFor(
      () => {
        expect(mocks.upsertDomainProfile).toHaveBeenCalledWith({
          categories: draft.categories,
          domain: "finances",
          expectedVersion: 1,
          instructions: draft.instructions,
          objective: draft.objective,
          preferences: draft.preferences,
          sourceContexts: draft.sourceContexts,
          status: "active",
          summary: draft.summary,
        });
        observedActivation = true;
      },
      { timeout: 1_000, interval: 50 },
    );
    expect(observedActivation).toBe(false);
    await Promise.all([activationPayload, userEvent.setup().click(activate)]);
    expect(observedActivation).toBe(true);
    expect(mocks.upsertDomainProfile).toHaveBeenCalledTimes(1);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["assistant-setup-status"] });
    view.unmount();
  });

  it("shows approved Finance guidance separately from a pending draft", async () => {
    configureFinanceWorkspace();
    const approved = {
      categories: [],
      createdAt: now,
      domain: "finances" as const,
      id,
      instructions: ["Keep approved transfer safeguards active."],
      objective: "Operate from approved financial context.",
      preferences: { reviewCadence: "monthly" },
      sourceContexts: [
        {
          notes: null,
          purpose: "Approved household spending",
          sourceId: id,
          sourceLabel: "Approved checking",
        },
      ],
      status: "active" as const,
      summary: "This remains the operative guidance.",
      updatedAt: now,
      version: 2,
    };
    const draft = {
      ...approved,
      instructions: ["Proposed weekly review."],
      objective: "Propose revised financial context.",
      preferences: { reviewCadence: "weekly" },
      status: "draft" as const,
      summary: "This proposal is not operative yet.",
      version: 3,
    };
    mocks.getDomainProfile.mockResolvedValue(draft);
    mocks.getFinanceGuidedSetup.mockResolvedValue({
      ...(await mocks.getFinanceGuidedSetup()),
      guidance: {
        approvedProfile: approved,
        draftNotice:
          "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
        draftProposal: draft,
      },
    });

    const view = setup("/settings?page=finances");
    expect(await screen.findByText("Active + draft")).toBeVisible();
    expect(screen.getByText("Active approved guidance")).toBeVisible();
    expect(screen.getByText(approved.objective)).toBeVisible();
    expect(screen.getByText(approved.summary)).toBeVisible();
    expect(screen.getByText("Draft activation")).toBeVisible();
    expect(screen.getByText(draft.objective)).toBeVisible();
    expect(screen.getByText(draft.summary)).toBeVisible();
    view.unmount();
  });

  it("keeps Finance Inbox empty states and source failures explicit", async () => {
    const empty = setup("/finances/review");
    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Older questions and approvals" }),
    ).not.toBeInTheDocument();
    empty.unmount();
    configureFinanceWorkspace();
    mocks.getFinanceBudget.mockResolvedValue(financeEnvelope(null));
    mocks.getFinanceSnapshot.mockRejectedValue(new Error("Finance service unavailable"));
    const failed = setup("/finances");
    await waitFor(() => expect(mocks.getFinanceSnapshot).toHaveBeenCalled(), { timeout: 10_000 });
    expect(await readRecovery()).toBeInTheDocument();
    expect(await screen.findByText("No plan yet.")).toBeInTheDocument();
    failed.unmount();
  });

  it("opens older Finance approvals in the shared flow", async () => {
    mocks.listFinanceActionReviews.mockResolvedValue([
      {
        id,
        actionKind: "categorization",
        requestingAgentId: "Finance agent",
        sourceRefs: [],
        status: "pending",
        assumptions: [],
        changes: [
          { entityType: "finance_transaction", entityId: secondId, summary: "Categorize dinner" },
        ],
      },
    ]);
    mocks.listAgentAccessWorkItems.mockResolvedValue({
      items: [
        {
          id: `finance-action:${id}`,
          domain: "finances",
          title: "Approval",
          summary: "Categorize dinner",
          preview: [],
          kind: "review",
          action: { to: `/finances/review?approval=${id}` },
        },
      ],
      nextCursor: null,
      unavailableDomains: [],
      summary: { byDomain: { finances: 1 } },
    });
    const view = setup("/finances/review");
    const browser = userEvent.setup();
    expect(await screen.findByText("Review Categorization")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(mocks.approveFinanceActionReview).toHaveBeenCalledWith(id));
    view.unmount();
  });

  it("keeps calendar date navigation deterministic without loading unrelated workspaces", async () => {
    // Today no longer reads Tasks or Mail for sidebar badges; the workspace
    // switcher owns those live counts and loads them only when it opens.
    const today = setup("/today");
    await screen.findByRole("heading", { name: "up next" });
    expect(mocks.listTasks).not.toHaveBeenCalled();
    expect(mocks.listMailboxes).not.toHaveBeenCalled();
    today.unmount();

    const calendar = setup("/calendar");
    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Choose date" }));
    const datePicker = screen.getByRole("region", {
      name: "Calendar date picker",
    });
    const nextDate = within(datePicker).getByRole("button", { name: /July 14/ });
    await userEvent.setup().click(nextDate);
    expect(screen.queryByRole("region", { name: "Calendar date picker" })).not.toBeInTheDocument();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    calendar.unmount();
  });

  it.each(["/calendar/review", "/calendar/review/"])(
    "opens the shared review flow from %s",
    async (path) => {
      const view = setup(path);
      expect(await screen.findByRole("heading", { name: "Calendar reviews" })).toBeInTheDocument();
      await waitFor(() => expect(view.location.value).toContain("/calendar?review=open"));
      await userEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(await screen.findByRole("button", { name: "Today" })).toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
      view.unmount();
    },
  );

  it("keeps the calendar stable if its current-day marker is temporarily absent", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar?view=week");
    await screen.findByRole("button", { name: "Calendar view: week" });
    await screen.findByText("Focus block");
    const weekCalendar = document.querySelector(".week-calendar") as HTMLDivElement;
    weekCalendar.querySelector('button[aria-current="date"]')?.remove();
    await browser.click(screen.getByRole("button", { name: "Today" }));
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 12–18, 2026",
      }),
    ).toBeInTheDocument();
    view.unmount();
  });

  it("keeps calendar orientation in the pinned app navigation across views", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar?view=week");

    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(screen.queryByRole("region", { name: "Calendar orientation" })).not.toBeInTheDocument();
    const topNavigation = screen.getByRole("navigation", { name: "Top navigation" });
    const identity = topNavigation.querySelector(
      '[data-slot="workspace-app-bar-title"]',
    ) as HTMLElement;
    const controls = screen.getByRole("group", { name: "Calendar controls" });
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(identity.querySelector(".calendar-app-bar__identity-cluster")).toContainElement(
      within(identity).getByRole("heading", { name: "July 12–18, 2026" }),
    );
    expect(
      await screen.findByRole("navigation", { name: "Calendar week navigation" }),
    ).toHaveAttribute("data-slot", "workspace-secondary-app-bar");
    expect(within(topNavigation).getByRole("heading", { name: "July 12–18, 2026" })).toBeVisible();
    expect(within(topNavigation).queryByText(/^Now /)).not.toBeInTheDocument();
    expect(within(controls).getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed");
    expect(screen.getByRole("button", { name: "Create event" })).toHaveAttribute(
      "data-size",
      "icon",
    );

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(screen.getByRole("navigation", { name: "Calendar day navigation" })).toHaveAttribute(
      "data-slot",
      "workspace-secondary-app-bar",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "Monday, July 13, 2026",
      }),
    ).toBeVisible();

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(screen.getByRole("navigation", { name: "Calendar month navigation" })).toHaveAttribute(
      "data-slot",
      "workspace-secondary-app-bar",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 2026",
      }),
    ).toBeVisible();
    view.unmount();
  }, 15_000);

  it("morphs the calendar pill for date search and inline event creation", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar");
    await screen.findByText("Focus block");

    const search = screen.getByRole("combobox", { name: "Search Calendar" });
    await browser.click(search);
    expect(search).toHaveFocus();
    await browser.type(search, "last Christmas");
    await browser.click(await screen.findByRole("option", { name: /Go to.*Dec/i }));
    expect(view.location.value).toContain("date=2025-12-25");

    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(screen.getByRole("button", { name: /^Starts date,/ })).not.toHaveTextContent("2026");
    expect(screen.getByRole("button", { name: "Calendar: Personal" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Calendar: Personal" }));
    await browser.click(screen.getByRole("button", { name: "Selected Google" }));
    await browser.click(screen.getByRole("button", { name: "Add conferencing" }));
    const conferencingMenu =
      screen.queryByRole("button", { name: "Choose conferencing" }) ??
      screen.getByRole("button", { name: "Add conferencing" });
    await browser.click(conferencingMenu);
    await browser.click(screen.getByRole("menuitemradio", { name: "Paste meeting link" }));
    expect(screen.getByLabelText("Meeting link")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Meeting link" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Generate Google Meet" }));
    expect(screen.queryByLabelText("Meeting link")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("switch", { name: "All day" }));
    expect(screen.queryByLabelText("Starts time")).not.toBeInTheDocument();
    await browser.type(screen.getByLabelText("Title"), "Planning block");
    const addLocation = screen.queryByRole("button", { name: "Add location" });
    if (addLocation) await browser.click(addLocation);
    const location = screen.getByRole("combobox", { name: "Location" });
    fireEvent.change(location, { target: { value: "New York" } });
    await waitFor(() => expect(mocks.searchWeatherLocations).toHaveBeenCalledWith("New York"));
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          allDay: true,
          calendarId: nullColorCalendar.id,
          conferenceProvider: "google_meet",
          conferenceUrl: null,
          endsAt: "2026-07-14T00:00:00.000Z",
          location: "New York, New York, United States",
          startsAt: "2026-07-13T00:00:00.000Z",
          title: "Planning block",
        }),
      ),
    );
    expect(await screen.findByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
    view.unmount();
  });

  it("uses one slot-based app bar contract for every shell route", async () => {
    const routes = [
      ["/today", "today"],
      ["/calendar", "calendar"],
      ["/tasks", "tasks"],
      ["/mail", "mail"],
      ["/finances", "finances"],
      ["/finances/transactions", "finances"],
      ["/finances/accounts", "finances"],
      ["/finances/plan", "finances"],
      ["/finances/cashflow", "finances"],
      ["/finances/wealth", "finances"],
      ["/finances/activity", "finances"],
    ] as const;

    for (const [route, workspace] of routes) {
      const view = setup(route);
      const appBar = await screen.findByRole("navigation", { name: "Top navigation" });

      expect(appBar).toHaveAttribute("data-slot", "workspace-app-bar");
      expect(appBar).toHaveAttribute("data-workspace", workspace);
      expect(appBar.querySelector('[data-slot="workspace-app-bar-identity"]')).not.toBeNull();
      expect(appBar.querySelector('[data-slot="workspace-app-bar-context"]')).not.toBeNull();
      expect(appBar.querySelector('[data-slot="workspace-app-bar-actions"]')).not.toBeNull();
      if (workspace === "finances") {
        expect(appBar.querySelector('[data-slot="workspace-title-sentence"]')).not.toBeNull();
        expect(
          within(appBar).getByRole("combobox", { name: "Search Finances" }),
        ).toBeInTheDocument();
      }

      view.unmount();
    }
  });

  it("keeps Mail conversation and Finances child-route controls stable", async () => {
    const mail = setup("/mail?thread=example");
    await waitFor(() => {
      const currentAppBar = screen.getByRole("navigation", { name: "Top navigation" });
      expect(currentAppBar).toHaveAttribute("data-workspace", "mail");
      expect(
        within(currentAppBar).getByRole("combobox", { name: "Search Mail" }),
      ).toBeInTheDocument();
    });
    const mailAppBar = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(mailAppBar).getByRole("combobox", { name: "Search Mail" })).toBeInTheDocument();
    expect(
      within(mailAppBar).getByRole("button", { name: "Sync all mail accounts" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(mailAppBar).getByRole("button", {
          name: /^\d+ of \d+ mail accounts(?:, attention required)?$/,
        }),
      ).toBeInTheDocument(),
    );
    const mailSearch = within(mailAppBar).getByRole("combobox", { name: "Search Mail" });
    const sourceFilter = within(mailAppBar).getByRole("button", {
      name: /^\d+ of \d+ mail accounts/,
    });
    expect(
      mailSearch.compareDocumentPosition(sourceFilter) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(mailAppBar).queryByRole("button", { name: /compose|send/i }),
    ).not.toBeInTheDocument();
    mail.unmount();

    const finances = setup("/finances/transactions");
    await waitFor(() =>
      expect(screen.getByRole("navigation", { name: "Top navigation" })).toHaveAttribute(
        "data-workspace",
        "finances",
      ),
    );
    const financeControls = await screen.findByRole(
      "group",
      { name: "Transaction controls" },
      { timeout: 5_000 },
    );
    const financeHeader = screen.getByRole("navigation", { name: "Top navigation" });
    expect(financeHeader).toContainElement(financeControls);
    const addTransaction = screen.getByRole("button", { name: "Add in Transactions" });
    expect(addTransaction).toBeVisible();
    expect(financeHeader).not.toContainElement(addTransaction);
    expect(addTransaction.closest(".floating-action-region")).toHaveAttribute("data-align", "end");
    expect(
      within(financeHeader).getByRole("button", { name: "Transaction view: Table" }),
    ).toBeVisible();
    expect(
      within(financeHeader).queryByRole("button", { name: "Add in Finances" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add in Transactions" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add transaction" }));
    expect(await screen.findByRole("dialog", { name: "Add a transaction" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    finances.unmount();
  });

  it("moves focus to Back only when the Mac reader hides its row and returns to the opener", async () => {
    vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
    const browser = userEvent.setup();
    setup("/mail");
    const row = await screen.findByRole("button", { name: /Project update/ });
    const rects = vi.spyOn(row, "getClientRects");
    rects.mockReturnValue([new DOMRect(0, 0, 280, 60)] as unknown as DOMRectList);
    row.focus();
    await browser.keyboard("{Enter}");
    const back = await screen.findByRole("button", { name: "Back to conversations" });
    expect(row).toHaveFocus();
    await browser.click(back);
    expect(row).toHaveFocus();

    rects.mockReturnValue([] as unknown as DOMRectList);
    await browser.keyboard("{Enter}");
    expect(await screen.findByRole("button", { name: "Back to conversations" })).toHaveFocus();
    await browser.keyboard("{Enter}");
    expect(row).toHaveFocus();
  });

  it("switches Mail list scopes without retaining a selected conversation", async () => {
    const browser = userEvent.setup();
    const view = setup("/mail?thread=f1000000-0000-4000-8000-000000000136");

    const mailboxes = await screen.findByRole("navigation", { name: "Mailboxes" });
    await browser.click(await within(mailboxes).findByRole("link", { name: "Starred" }));

    expect(view.location.value).toBe("/mail?view=starred");
    expect(within(mailboxes).getByRole("link", { name: /^Inbox/ })).toBeInTheDocument();
    expect(within(mailboxes).getByRole("link", { name: "Unread" })).toBeInTheDocument();
    expect(within(mailboxes).getByRole("link", { name: "Snoozed" })).toBeInTheDocument();
    view.unmount();
  });

  it("describes task material with scheduled, note-only, and blank states", async () => {
    mocks.listTasks.mockImplementation(async (query) => ({
      items: query.listId
        ? [
            { ...task, dueAt: null, estimateMinutes: null, notes: null, scheduledAt: null },
            {
              ...task,
              dueAt: null,
              estimateMinutes: null,
              id: "99999999-9999-4999-8999-999999999999",
              scheduledAt: "2026-07-13T14:00:00.000Z",
              title: "Reserved work",
            },
          ]
        : [task],
      nextCursor: null,
    }));
    const view = setup("/tasks");
    expect(await screen.findByRole("button", { name: "Open Draft brief" })).toBeInTheDocument();
    expect(screen.queryByText("No date or estimate yet")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Reserved work" })).toHaveTextContent(
      "Reserved Today, 2:00 PM",
    );
    view.unmount();
  });

  it("summarizes actionable work instead of planning-window capacity", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 0 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const noTime = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    expect(screen.queryByText(/free until/)).not.toBeInTheDocument();
    noTime.unmount();

    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 30 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const minutes = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    minutes.unmount();

    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 90 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const mixed = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    mixed.unmount();
  });

  it("profile inline fields open in place and save only the edited field", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Email" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const email = screen.getByLabelText("Email");
    await browser.clear(email);
    await browser.type(email, "finished@example.com");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({ email: "finished@example.com" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("profile inline fields discard cancelled drafts", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Draft");
    await browser.keyboard("{Escape}");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("profile time autocomplete rejects reversed workdays and saves a valid selection", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const end = await screen.findByLabelText("Day end");
    await browser.clear(end);
    await browser.type(end, "8:00 am");
    await browser.click(await screen.findByRole("option", { name: "8:00 AM" }));
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(end).toHaveAttribute("aria-invalid", "true");
    expect(end).toHaveAccessibleDescription("Day end must be after day start.");
    expect(end).toHaveValue("8:00 AM");
    await browser.tab();
    expect(end).toHaveValue("8:00 AM");
    await browser.click(end);
    expect(end).toHaveValue("8:00 AM");
    expect(await screen.findByText("Check the highlighted settings fields.")).toBeInTheDocument();
    await browser.clear(end);
    await browser.type(end, "6:07 pm");
    await browser.click(await screen.findByRole("option", { name: "6:07 PM" }));
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ workdayEndMinute: 1087 }));
  });
  it("profile inline fields retain a rejected draft and support retrying", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Email" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const email = screen.getByLabelText("Email");
    await browser.clear(email);
    await browser.type(email, "new@example.com");
    mocks.updateUser.mockRejectedValueOnce(
      new ApiClientError({
        code: "invalid_request",
        status: 400,
        message: "private validation details",
        details: [{ path: ["email"], format: "email", code: "invalid_format" }],
      }),
    );
    await browser.keyboard("{Enter}");
    expect(
      await screen.findByText("Enter an email address in the format name@example.com."),
    ).toBeInTheDocument();
    expect(email).toHaveValue("new@example.com");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("private validation details")).not.toBeInTheDocument();
  });
  it("profile inline fields expose email confirmation where the address is edited", async () => {
    mocks.getMe.mockResolvedValue({ ...user, emailVerified: false });
    setup("/settings?page=profile");
    expect(await screen.findByText("Confirmation needed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Email" }));
    expect(screen.getByRole("button", { name: "Resend confirmation" })).toBeInTheDocument();
  });

  it("profile inline fields save on blur without duplicate writes", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(
      await screen.findByRole("button", { name: "Edit First name" }, { timeout: 5_000 }),
    );
    const input = screen.getByLabelText("First name");
    await browser.clear(input);
    await browser.type(input, "Taylor");
    await browser.tab();
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    expect(mocks.updateUser).toHaveBeenCalledWith({
      displayName: expect.stringContaining("Taylor"),
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("retains a failed name edit on the retired Appearance link and reports it only in Sonner", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=appearance");
    await browser.click(
      await screen.findByRole("button", { name: "Edit First name" }, { timeout: 5_000 }),
    );
    const input = screen.getByLabelText("First name");
    await browser.clear(input);
    await browser.type(input, "Robin");
    mocks.updateUser.mockRejectedValueOnce(new Error("internal provider exception"));
    await browser.tab();
    const message = /Couldn’t confirm whether we could save your first name/;
    await findToast(message);
    expectNoInlineResult(message);
    expect(screen.queryByText("internal provider exception")).toBeNull();
    expect(input).toHaveValue("Robin");
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    await browser.click(input);
    await browser.keyboard("{Enter}");
    await screen.findByRole("button", { name: "Edit First name" });
    expect(mocks.updateUser).toHaveBeenCalledTimes(2);
  });

  it("serializes sibling name edits without overwriting a pending first name", async () => {
    const browser = userEvent.setup();
    let resolveFirst: (value: typeof user) => void = () => {};
    mocks.updateUser
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementation(async (input) => ({ ...user, ...input }));
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Taylor{Enter}");
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    await browser.click(screen.getByRole("button", { name: "Edit Last name" }));
    await browser.clear(screen.getByLabelText("Last name"));
    await browser.type(screen.getByLabelText("Last name"), "Adams{Enter}");
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst({ ...user, displayName: "Taylor User" });
    });
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenNthCalledWith(2, { displayName: "Taylor Adams" }),
    );
  });

  it("serializes Home and name edits through the same profile cache owner", async () => {
    const browser = userEvent.setup();
    let resolveHome: (value: typeof user) => void = () => {};
    mocks.updateUser
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHome = resolve;
          }),
      )
      .mockImplementation(async (input) => ({ ...user, ...input }));
    setup("/settings?page=profile");
    await browser.type(await screen.findByLabelText("Home"), "New York");
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    await browser.click(screen.getByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Taylor{Enter}");
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveHome(user);
    });
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenNthCalledWith(2, { displayName: "Taylor User" }),
    );
  });

  it("persists an empty Home when its text is cleared and blurred", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        label: "New York",
        coordinates: { latitude: 40.7, longitude: -74 },
        timezone: "America/New_York",
      },
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const home = await screen.findByLabelText("Home");
    await browser.clear(home);
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.tab();
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ homeLocation: null }));
  });

  it("profile phone starts with details before verification", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Phone" }));
    expect(screen.getByRole("dialog", { name: "Phone settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Phone")).toBeInTheDocument();
    expect(screen.getByLabelText("Country")).toBeEnabled();
    expect(screen.getByLabelText("Allow agent text messages")).toBeEnabled();
    expect(screen.queryByLabelText("Verification code")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send verification code" })).toBeDisabled();
    await browser.type(screen.getByLabelText("Phone"), "5555550123");
    await browser.click(screen.getByLabelText("Allow agent text messages"));
    await browser.click(screen.getByRole("button", { name: "Send verification code" }));
    expect(await screen.findByLabelText("Verification code")).toBeEnabled();
    expect(screen.queryByLabelText("Country")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Phone")).toHaveValue("5555550123");
    expect(screen.getByLabelText("Allow agent text messages")).toBeChecked();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the global toast host outside the app shell grid", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        matches: false,
        removeEventListener: vi.fn(),
      }),
    });
    const view = setup("/settings?page=profile");

    const toaster = await screen.findByRole("region", { name: /notifications/i });
    expect(toaster.closest(".app-shell")).toBeNull();

    view.unmount();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it("profile selectors save only selected places and timezone choices directly", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const home = await screen.findByLabelText("Home");
    await browser.type(home, "New York");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        expect.objectContaining({
          planningTimezone: "America/New_York",
          homeLocation: expect.objectContaining({ label: "New York, New York, United States" }),
        }),
      ),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const timezone = screen.getByLabelText("Time zone");
    await browser.clear(timezone);
    await browser.type(timezone, "London");
    expect(screen.getAllByRole("option").length).toBeLessThanOrEqual(6);
    await browser.click(await screen.findByRole("option", { name: "Europe/London" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({ planningTimezone: "Europe/London" }),
    );
  });
});
