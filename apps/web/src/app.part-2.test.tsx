// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  id,
  latestTaskPageRequest,
  macWindow,
  mocks,
  now,
  openTaskContainer,
  openTaskCreation,
  personalOsSetupFixture,
  secondId,
  setup,
  task,
  thirdId,
  user,
} from "./app.test-support.js";
import type { ExpoWorkspace } from "./components/expo-workspace.js";

describe("Personal OS web app", () => {
  // Memory, Tasks and Finances are lazy page bodies that these tests navigate into. Compile them
  // once here, so cold transformation stays out of each test's timeout and of the navigation
  // assertions' deadlines, which measure rendering rather than module compilation.
  beforeAll(async () => {
    await Promise.all([
      import("./features/knowledge/page.js"),
      import("./features/tasks/workspace-page.js"),
      import("./features/finances/workspace-page.js"),
    ]);
  }, 60_000);

  it.each(["/today", "/today?verifyEmail=", "/today?resetPassword="])(
    "recovers account failure without a layout banner at %s",
    async (path) => {
      mocks.getMe.mockRejectedValueOnce(new TypeError("Load failed"));
      const view = setup(path);
      expect(
        await screen.findByRole("dialog", { name: "Reconnect to your account" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await userEvent.setup().keyboard("{Escape}");
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
      view.unmount();
    },
  );

  it("keeps a stale account workspace mounted behind recovery until the authoritative retry succeeds", async () => {
    const view = setup("/settings?page=profile");
    await screen.findByRole("heading", { name: "Test User" });
    mocks.getMe.mockRejectedValueOnce(new Error("private database failure"));
    await act(async () => {
      await view.queryClient.invalidateQueries({ queryKey: ["me"] });
    });
    expect(
      await screen.findByRole("dialog", { name: "Reconnect to your account" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Test User")).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t refresh your account.")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps desktop workspaces directly reachable beside contextual navigation", async () => {
    setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });
    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    expect(
      within(rail)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual([
      "Today at a Glance",
      "Calendar",
      "Tasks",
      "Mail",
      "Finances",
      "Messages",
      "Settings",
    ]);
    expect(within(rail).getByRole("link", { name: "Messages" })).toHaveAttribute(
      "href",
      "/messages",
    );
    expect(within(rail).getByRole("link", { name: "Messages" })).not.toHaveAttribute(
      "data-workspace",
    );
    expect(screen.queryByRole("button", { name: "Switch workspace" })).not.toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Today at a Glance" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      within(rail)
        .getByRole("link", { name: "Today at a Glance" })
        .querySelector(".workspace-icon"),
    ).toBeNull();
    for (const label of ["Calendar", "Tasks", "Mail", "Finances"]) {
      expect(
        within(rail).getByRole("link", { name: label }).querySelector(".workspace-icon"),
      ).toBeNull();
      expect(within(rail).getByRole("link", { name: label }).querySelector("svg")).not.toBeNull();
    }
    await browser.click(within(rail).getByRole("link", { name: "Settings" }));
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    mocks.searchKnowledge.mockResolvedValue({
      schemaVersion: 1,
      state: "available",
      epoch: 1,
      items: [],
      nextCursor: null,
    });
    mocks.listKnowledgeTags.mockResolvedValue({ tags: [], aliases: [] });
    const memory = within(sidebar).getByRole("link", { name: "Memory" });
    expect(memory).toHaveAttribute("href", "/settings?page=memory");
    expect(memory.querySelector("svg")).not.toBeNull();
    await browser.click(memory);
    expect(await screen.findByRole("tab", { name: "Trash" })).toBeInTheDocument();
    expect(await screen.findByText("No matching memory")).toBeInTheDocument();
    await browser.click(within(sidebar).getByRole("link", { name: "Goals & Motives" }));
    expect(await screen.findByText("Active Outcomes")).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(rail).getByRole("link", { name: "Today at a Glance" })).not.toHaveAttribute(
      "aria-current",
    );
    await browser.click(within(rail).getByRole("link", { name: "Tasks" }));
    await screen.findByRole("heading", { name: "Tasks" });
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(taskSidebar).toHaveAttribute("data-slot", "sidebar");
    expect(taskSidebar.querySelector('[data-slot="sidebar-header"]')).toBeNull();
    expect(within(taskSidebar).getByText("Views")).toBeVisible();
    const taskHeader = screen.getByRole("navigation", { name: "Top navigation" });
    expect(
      within(within(taskHeader).getByRole("navigation", { name: "Page breadcrumbs" })).getByRole(
        "link",
        { name: "Tasks" },
      ),
    ).toHaveAttribute("href", "/tasks");
    expect(within(taskHeader).getByRole("button", { name: "Tasks view: Inbox" })).toBeVisible();
    expect(
      within(rail).getByRole("link", { name: "Tasks" }).querySelector(".workspace-icon"),
    ).toBeNull();
    expect(
      within(rail)
        .getByRole("link", { name: "Today at a Glance" })
        .querySelector(".workspace-icon"),
    ).toBeNull();
    expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await browser.click(within(rail).getByRole("link", { name: "Finances" }));
    expect(
      await screen.findByRole("region", { name: "Finance key metrics" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Finances Sidebar" })).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Finances" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }, 15_000);

  it.each(["calendar", "mail", "tasks", "finances"])(
    "puts the compact switcher and review alert in the mobile %s header",
    async (workspace) => {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: vi.fn().mockReturnValue({
          addEventListener: vi.fn(),
          addListener: vi.fn(),
          matches: true,
          media: "(max-width: 900px)",
          removeEventListener: vi.fn(),
          removeListener: vi.fn(),
        }),
      });
      setup(`/${workspace}`);
      const header = await screen.findByRole("navigation", { name: "Top navigation" });
      expect(within(header).getByRole("button", { name: "Switch workspace" })).toHaveAttribute(
        "data-active",
        "true",
      );
      expect(await within(header).findByRole("button", { name: /review/ })).toBeInTheDocument();
      const dock = screen.queryByRole("navigation", { name: "Workspace sections" });
      if (dock && workspace !== "calendar") {
        expect(
          within(dock).queryByRole("button", { name: "Switch workspace" }),
        ).not.toBeInTheDocument();
        await userEvent.click(
          within(dock).getByRole("link", {
            name: workspace === "finances" ? "money" : workspace === "mail" ? "mailboxes" : "views",
          }),
        );
        const sheet = screen.getByRole("main");
        expect(
          within(sheet).getByRole("link", {
            name:
              workspace === "finances"
                ? "Transactions"
                : workspace === "mail"
                  ? "Unread"
                  : /^Inbox(?: \d+)?$/,
          }),
        ).toBeInTheDocument();
        expect(within(sheet).queryByText("Log out")).not.toBeInTheDocument();
      }
    },
  );

  it("uses mobile section pages and opens their child destinations", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=goals");

    await screen.findByRole("heading", { name: "Goals" });
    expect(screen.getByRole("navigation", { name: "Workspace sections" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Navigation" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("button", {
        name: "Switch workspace",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Calendar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Workspace actions" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "personal" }));
    expect(screen.getByRole("heading", { name: "personal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create in Tasks" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Goals & Motives/ }).querySelector("svg"),
    ).not.toBeNull();
    expect(screen.getByRole("link", { name: /^Memory/ })).toHaveAttribute(
      "href",
      "/settings?page=memory",
    );
    expect(screen.queryByRole("button", { name: "Test account" })).not.toBeInTheDocument();
    expect(screen.queryByText("Change password")).not.toBeInTheDocument();
    expect(screen.queryByText("Log out")).not.toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await browser.click(screen.getByRole("button", { name: "Switch workspace" }));
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await browser.click(screen.getByRole("menuitem", { name: "Tasks" }));
    expect(await screen.findByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "history" }));
    expect(screen.getByRole("link", { name: "Trash" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "views" }));
    expect(screen.getByRole("link", { name: "All" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Search Tasks" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "today",
      }),
    ).toHaveAttribute("href", "/tasks?view=today");
    expect(screen.queryByRole("button", { name: "Create in Tasks" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Task filters" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      view: "all",
      kind: "reminder",
      limit: 50,
    });
  });

  it("keeps account sections reachable from the narrow dock without adding a workspace", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    const dock = await screen.findByRole("navigation", { name: "Workspace sections" });
    expect(
      within(dock).queryByRole("button", { name: "Switch workspace" }),
    ).not.toBeInTheDocument();
    const header = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(header).getByRole("button", { name: "Switch workspace" })).toBeInTheDocument();

    await browser.click(screen.getByRole("link", { name: "app" }));
    // nohmi follows the system theme, so Settings has no Appearance page.
    expect(screen.queryByRole("link", { name: "Appearance" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "workspaces" }));
    expect(screen.getByRole("link", { name: "Mail" })).toHaveAttribute(
      "href",
      "/settings?page=mail",
    );
    expect(
      await screen.findByRole("status", { name: "Mail: Action required" }),
    ).toBeInTheDocument();

    // Settings follows the five workspaces as the selected utility destination.
    await browser.click(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("button", {
        name: "Switch workspace",
      }),
    );
    const workspaceMenu = screen.getByRole("menu", { name: "Switch workspace" });
    expect(within(workspaceMenu).getAllByRole("menuitem")).toHaveLength(11);
    expect(within(workspaceMenu).getByRole("menuitem", { name: "Messages" })).toHaveAttribute(
      "href",
      "/messages",
    );
    expect(
      within(workspaceMenu)
        .getAllByRole("menuitem")
        .filter((item) => item.getAttribute("aria-current") === "page"),
    ).toEqual([within(workspaceMenu).getByRole("menuitem", { name: "Settings" })]);
  });

  it("marks only workspace settings with a current person-owned action", async () => {
    const basePlan = personalOsSetupFixture();
    mocks.getPersonalOsSetup.mockImplementation(
      async ({ domain = "mail" }: { domain?: "calendar" | "finances" | "mail" | "tasks" } = {}) =>
        domain === "mail"
          ? { ...basePlan, domain }
          : {
              ...basePlan,
              connection: { lastObservedAt: now, observed: true },
              currentStepId: "complete",
              domain,
              nextAction: `${domain} setup is active.`,
              progress: { completed: 4, total: 4 },
              selectedStepId: "complete",
              status: "complete",
              steps: [
                {
                  ...basePlan.steps[0],
                  id: "complete",
                  owner: "nohmi",
                  state: "complete",
                  title: "Confirm setup",
                  userAction: null,
                },
              ],
            },
    );

    setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    const mailItem = within(sidebar).getByRole("link", { name: "Mail" }).closest("li");
    if (!(mailItem instanceof HTMLElement)) throw new Error("Mail settings item was not rendered.");
    expect(
      await within(mailItem).findByRole("status", { name: "Mail: Action required" }),
    ).toBeVisible();
    const financesItem = within(sidebar).getByRole("link", { name: "Finances" }).closest("li");
    if (!(financesItem instanceof HTMLElement)) {
      throw new Error("Finances settings item was not rendered.");
    }
    expect(within(financesItem).queryByText("Action required")).not.toBeInTheDocument();
  });

  it("applies the account section permission rule to the sidebar and the dock alike", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    const view = setup("/settings?page=security");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).queryByRole("link", { name: "Invitations" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Invitations" })).toBeInTheDocument();
    view.unmount();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    await screen.findByRole("navigation", { name: "Workspace sections" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    expect(screen.getByRole("link", { name: "Security & Access" })).toBeInTheDocument();
  });

  it("keeps Today free of contextual navigation beside the desktop rail", async () => {
    setup("/today");

    await screen.findByRole("heading", { name: "up next" });
    expect(screen.queryByRole("complementary", { name: "Today Sidebar" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Workspace sections" }),
    ).not.toBeInTheDocument();
    const topNavigation = screen.getByRole("navigation", { name: "Top navigation" });
    expect(screen.getByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
    expect(
      within(topNavigation).queryByRole("button", { name: "Switch workspace" }),
    ).not.toBeInTheDocument();
    expect(
      within(topNavigation).queryByRole("button", { name: "Account menu" }),
    ).not.toBeInTheDocument();
  });

  it("keeps keyboard focus on visible navigation when collapsing and restoring the rail", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
    const handle = screen.getByRole("separator", { name: "Minimize workspace rail" });
    handle.focus();
    await browser.keyboard("{Home}");

    const switcher = await screen.findByRole("button", { name: "Switch workspace" });
    await waitFor(() => expect(switcher).toHaveFocus());
    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).toBeNull();
    expect(localStorage.getItem("nohmi.workspace-rail-collapsed.v1")).toBe("true");

    await browser.click(switcher);
    await browser.click(screen.getByRole("menuitem", { name: "Show workspace rail" }));
    await waitFor(() => expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveFocus());
    expect(view.location.value).toBe("/tasks");
    expect(localStorage.getItem("nohmi.workspace-rail-collapsed.v1")).toBe("false");
  });

  it("opens the Mac account menu with workspace-specific settings and restores chat", async () => {
    const browser = userEvent.setup();
    const reveal = vi.fn();
    const { location } = macWindow("/tasks?view=all");
    window.addEventListener("nohmi-reveal-chat", reveal);
    try {
      const account = await screen.findByRole("button", { name: "Account menu" });
      await browser.click(account);
      const menu = within(await screen.findByRole("menu", { name: "Account menu" }));
      expect(menu.queryByRole("menuitem", { name: "Messages" })).toBeNull();
      expect(menu.getByRole("menuitem", { name: "Tasks Settings" })).toHaveAttribute(
        "href",
        "/settings?page=tasks",
      );
      expect(menu.getByRole("menuitem", { name: "Agent Settings" })).toHaveAttribute(
        "href",
        "/settings?page=connections&subpage=agent-settings",
      );
      await browser.click(menu.getByRole("menuitem", { name: "Agent Chat" }));
      expect(reveal).toHaveBeenCalledOnce();
      expect(location.value).toBe("/tasks?view=all");
    } finally {
      window.removeEventListener("nohmi-reveal-chat", reveal);
    }
  });
  it("keeps Mac agent setup, permissions, reviews and policy reachable in one directory", async () => {
    const browser = userEvent.setup();
    macWindow("/tasks?view=today");
    await browser.click(await screen.findByRole("button", { name: "Account menu" }));
    expect(screen.queryByRole("menuitem", { name: "Profile" })).toBeNull();
    await browser.click(await screen.findByRole("menuitem", { name: "Agent Settings" }));
    expect(await screen.findByRole("link", { name: "Open Connected Agents" })).toHaveAttribute(
      "href",
      "/settings?page=connections&subpage=agent-connections",
    );
    expect(screen.getByRole("link", { name: "Open Reviews" })).toHaveAttribute(
      "href",
      "/settings?page=reviews",
    );
    expect(screen.getByRole("link", { name: "Open Workspace Access" })).toHaveAttribute(
      "href",
      "/settings?page=security&subpage=workspace-access",
    );
    expect(screen.getByText("Agent review policy")).toBeVisible();
    await browser.click(screen.getByRole("button", { name: "Setup protocol details" }));
    expect(await screen.findByText("Agent setup request")).toBeVisible();
  });

  it("uses Mac workspace defaults from the picker and stops following today after selecting a date", async () => {
    const browser = userEvent.setup();
    localStorage.setItem("nohmi.workspace-rail-collapsed.v1", "true");
    const { command, location, postMessage } = macWindow("/tasks?view=all");
    await browser.click(await screen.findByRole("button", { name: "Switch workspace" }));
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaces: expect.arrayContaining(["tasks", "calendar", "mail", "finances"]),
      }),
    );
    await waitFor(() => expect(location.value).toBe("/calendar?view=day&follow=1"));
    const filters = within(await screen.findByRole("group", { name: "Calendar filters" }));
    await browser.click(filters.getByRole("button", { name: /View.*Day/i }));
    const search = await screen.findByRole("combobox", { name: "Search View" });
    await browser.type(search, "week{Enter}");
    await waitFor(() => expect(location.value).toContain("view=week"));
    await browser.click(filters.getByRole("button", { name: /Date:/ }));
    const picker = within(await screen.findByLabelText("Calendar date picker"));
    const days = picker
      .getAllByRole("gridcell")
      .flatMap((cell) => within(cell).queryAllByRole("button"));
    const day = days.find((button) => button.textContent === "12");
    if (!day) throw Error("Missing date button");
    await browser.click(day);
    await waitFor(() => expect(location.value).toContain("follow=0"));
    expect(location.value).toMatch(/date=\d{4}-\d\d-12/);
    expect(screen.queryByLabelText("Calendar date picker")).toBeNull();
    command("tasks");
    await waitFor(() => expect(location.value).toBe("/tasks?view=today"));
    command("rail");
    expect(await screen.findByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
  });

  it.each([
    ["mail", "/mail?managed=setup"],
    ["finances", "/finances/automations"],
  ])("opens Mac workspace automations for %s", async (workspace, destination) => {
    const { command, location } = macWindow("/tasks?view=all");
    await screen.findByRole("navigation", { name: "Workspace navigation" });
    command("automations");
    expect(location.value).toBe("/tasks?view=all");
    command(workspace);
    await waitFor(() => expect(location.value).toBe(`/${workspace}`));
    command("automations");
    await waitFor(() => expect(location.value).toBe(destination));
    expect(
      await screen.findByText("Workspace Automations", {
        selector: '[data-slot="workspace-app-bar-title"] *',
      }),
    ).toBeVisible();
  });
  it.each([
    ["/messages?workspace=tasks", "/tasks?view=today"],
    ["/finances/chat", "/finances"],
    [
      "/finances/chat?message=source%2Bitem&review=old#source",
      "/finances?message=source%2Bitem#source",
    ],
    ["/finances/assistant?view=Conversation&question=q", "/finances?question=q"],
    ["/messages?workspace=finances&batch=b", "/finances?batch=b"],
    ["/finances/chat?message=%0Aalert", "/finances"],
    ["/finances/assistant?view=Conversation", "/finances"],
    ["/finances/profile#details", "/settings?page=finances&financeSection=profile#details"],
    ["/finances/setup?section=accounts", "/settings?page=finances&financeSection=accounts"],
  ])(
    "redirects Mac legacy destination %s without losing the intended workspace",
    async (path, destination) => {
      const { location } = macWindow(path);
      await waitFor(() => expect(location.value).toBe(destination));
    },
  );

  it("keeps the Mac sidebar keyboard handle reachable with the workspace rail hidden", async () => {
    vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
    localStorage.setItem("nohmi.workspace-rail-collapsed.v1", "true");
    const browser = userEvent.setup();
    setup("/tasks");
    const collapse = await screen.findByRole("button", { name: "Collapse sidebar" });
    act(() => collapse.focus());
    await browser.keyboard("{Enter}");
    const handle = screen.getByRole("separator", { name: "Collapse or show sidebar" });
    expect(handle).toHaveFocus();
    expect(handle).toHaveAttribute("aria-valuetext", "Collapsed");
    await browser.keyboard("{ArrowRight}");
    expect(handle).toHaveAttribute("aria-valuetext", "Expanded");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("preserves a legacy chat link’s preview and message anchor in the shared view", async () => {
    const view = setup("/tasks/messages?preview=messages#message-demo-five");
    await waitFor(() =>
      expect(view.location.value).toBe(
        "/messages?preview=messages&workspace=tasks#message-demo-five",
      ),
    );
    expect(await screen.findByText(/Design preview · fictional messages/)).toBeVisible();
    expect(
      screen.getByText("Your reminder is set for 2 PM today: finish the proposal."),
    ).toBeVisible();
  });

  it.each([
    ["/finances/plan", "Plan", "page"],
    ["/finances/assistant", "Assistant", "page"],
    ["/finances/chat", "Chat", "panes"],
    ["/finances/assistant?view=Conversation", "Assistant", "panes"],
    ["/finances/assistant?view=Activity", "Assistant", "page"],
  ])("names the Expo Finance page at %s in the shared header", async (url, title, mode) => {
    if (mode === "panes") localStorage.setItem("finance-chat-hidden", "false");
    mocks.listAgentAccessWorkItems.mockResolvedValue({
      items: [],
      nextCursor: null,
      unavailableDomains: [],
      summary: { byDomain: { finances: 2 } },
    });
    const pathname = new URL(url, "http://localhost").pathname;
    setup(url, {
      pathname,
      owns: (path) => path === pathname,
      render: (active) => active && <div>Finance body</div>,
      wrap: (_account, content) => content,
      enter: vi.fn(),
      manager: () => null,
      onSignedOut: vi.fn(),
    });
    expect(await screen.findByText("Finance body")).toBeVisible();
    const bar = screen.getByRole("navigation", { name: "Top navigation" });
    expect(bar.querySelector(".workspace-app-bar__title")).toHaveTextContent(title);
    expect(bar.closest(".workspace")).toHaveAttribute("data-content-mode", mode);
    // Every Finance page keeps a review entry point, including a conversation without the chat pane.
    expect(await within(bar).findByRole("button", { name: "2 items need review" })).toBeVisible();
    if (mode === "panes") {
      expect(screen.queryByRole("complementary", { name: "Agent chat" })).toBeNull();
      expect(screen.queryByRole("button", { name: /^(Open|Hide) agent chat$/ })).toBeNull();
    } else {
      expect(screen.getByRole("button", { name: "Open agent chat" })).toBeVisible();
    }
  });

  it("keeps the manager draft when moving between Expo Today and compatibility Settings", async () => {
    const browser = userEvent.setup();
    const expo: ExpoWorkspace = {
      pathname: "/today",
      owns: (pathname) => pathname === "/today",
      render: (active) => active && <h2>Published daily board</h2>,
      wrap: (_account, content) => content,
      enter: vi.fn(),
      manager: () => <textarea aria-label="Manager draft" />,
      onSignedOut: vi.fn(),
    };
    setup("/today", expo);
    expect(await screen.findByRole("heading", { name: "Published daily board" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "up next" })).toBeNull();
    await browser.type(
      screen.getByRole("textbox", { name: "Manager draft" }),
      "Check tomorrow’s calendar",
    );
    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    await browser.click(within(rail).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Profile", level: 2 })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Manager draft" })).toHaveValue(
      "Check tomorrow’s calendar",
    );
    await browser.click(within(rail).getByRole("link", { name: "Today at a Glance" }));
    expect(await screen.findByRole("heading", { name: "Published daily board" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Manager draft" })).toHaveValue(
      "Check tomorrow’s calendar",
    );
  });

  it("clears the Expo account on a signed-out protected deep link before opening its workspace", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const expo: ExpoWorkspace = {
      pathname: "/today",
      owns: () => true,
      render: vi.fn(),
      wrap: vi.fn(),
      enter: vi.fn(),
      manager: vi.fn(),
      onSignedOut: vi.fn(),
    };
    const view = setup("/today?source=brief#decisions", expo);
    await waitFor(() =>
      expect(view.location.value).toBe("/login?next=%2Ftoday%3Fsource%3Dbrief%23decisions"),
    );
    expect(expo.onSignedOut).toHaveBeenCalled();
    expect(expo.render).not.toHaveBeenCalled();
    expect(expo.manager).not.toHaveBeenCalled();
  });

  it("uses a direct workspace rail without hover previews or destination prefetch", async () => {
    const view = setup("/tasks");
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "Tasks" });
    await screen.findByText("Draft brief");
    mocks.getDailyBrief.mockClear();
    mocks.listEvents.mockClear();
    mocks.listTasks.mockClear();
    mocks.listMailThreads.mockClear();
    mocks.getFinanceOverview.mockClear();

    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    const calendar = within(rail).getByRole("link", { name: "Calendar" });
    await browser.hover(calendar);
    calendar.focus();
    expect(view.container.querySelector(".workspace-preview")).not.toBeInTheDocument();
    expect(mocks.getDailyBrief).not.toHaveBeenCalled();
    expect(mocks.listEvents).not.toHaveBeenCalled();
    expect(mocks.listTasks).not.toHaveBeenCalled();
    expect(mocks.listMailThreads).not.toHaveBeenCalled();
    expect(mocks.getFinanceOverview).not.toHaveBeenCalled();

    await browser.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "none",
    );
  });

  it("moves workspace pages in the same direction as the menu selection", async () => {
    const view = setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );

    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "down",
    );

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    );

    expect(await screen.findByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "up",
    );
  });

  it("organizes Tasks with everyday views and pinned projects", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(taskSidebar).queryByRole("link", { name: "Scheduled" })).not.toBeInTheDocument();
    expect(
      within(taskSidebar).queryByRole("button", { name: "More views" }),
    ).not.toBeInTheDocument();
    expect(within(taskSidebar).getByText("Pinned")).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/tasks?view=today",
    );
    expect(within(taskSidebar).getByRole("link", { name: "Upcoming" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "All" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "History" })).toBeInTheDocument();
    expect(within(taskSidebar).queryByRole("link", { name: "Completed" })).not.toBeInTheDocument();
    expect(within(taskSidebar).queryByRole("link", { name: "Cancelled" })).not.toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Trash" })).toBeInTheDocument();
    const inboxLink = screen.getByRole("link", { name: "Inbox" });
    expect(inboxLink).toHaveAttribute("aria-current", "page");
    expect(inboxLink).toHaveAttribute("href", "/tasks");
    expect(within(taskSidebar).getByRole("link", { name: "Work" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();

    await browser.click(within(taskSidebar).getByRole("link", { name: "Work" }));
    expect(view.location.value).toBe(`/tasks?list=${secondId}`);
    expect(await within(taskSidebar).findByRole("link", { name: "Launch" })).toHaveAttribute(
      "href",
      `/tasks?list=${secondId}&project=${thirdId}`,
    );
    await browser.click(within(taskSidebar).getByRole("link", { name: "Launch" }));
    expect(view.location.value).toBe(`/tasks?list=${secondId}&project=${thirdId}`);
    expect(await screen.findByRole("button", { name: "Tasks view: Launch" })).toBeInTheDocument();
    expect(screen.getByText("Release the new workspace")).toBeInTheDocument();
    expect(screen.getByText(/Target Aug 1, 2026/)).toBeInTheDocument();
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual({
        sort: "default",
        group: "none",
        view: "all",
        kind: "task",
        listId: secondId,
        limit: 50,
        projectId: thirdId,
      }),
    );

    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Capture a task");
    expect(mocks.getActiveReminderPreferences).toHaveBeenCalledWith(user.id);
    expect(
      await screen.findByRole("option", { name: "Use account default (off)" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Status")).not.toBeInTheDocument();
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    expect(screen.getByLabelText("Deadline")).not.toBe(screen.getByLabelText("Reserved time"));
    await browser.type(screen.getByLabelText("Task"), "Write task coverage");
    await browser.click(screen.getByText("More details"));
    await browser.type(screen.getByLabelText("Why it matters"), "Keep the workspace reliable");
    await browser.type(screen.getByLabelText("Estimate in minutes"), "25");
    await browser.type(screen.getByLabelText("Tags"), "quality, coverage");
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          estimateMinutes: 25,
          listId: secondId,
          projectId: thirdId,
          tags: ["quality", "coverage"],
          timezone: null,
          title: "Write task coverage",
          why: "Keep the workspace reliable",
        }),
      ),
    );
    await browser.click(screen.getByRole("checkbox", { name: "Complete Draft brief" }));
    await waitFor(() =>
      expect(mocks.completeTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
  });

  it("keeps pinned projects visible across views and reloads", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    let sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(sidebar).queryByRole("link", { name: "Tasks" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("button", { name: /(?:Expand|Collapse) Work projects/ }),
    ).not.toBeInTheDocument();
    expect(view.location.value).toBe("/tasks?view=today");
    await browser.click(within(sidebar).getByRole("link", { name: "Upcoming" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    view.unmount();
    const reloaded = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    await browser.click(within(sidebar).getByRole("link", { name: "Launch" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(sidebar).getByRole("link", { name: "Work" })).not.toHaveAttribute("aria-current");
    expect(sidebar.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await browser.click(within(sidebar).getByRole("link", { name: "All" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    reloaded.unmount();
  });

  it("creates a project from an unselected list and confirms archive without writing", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "From Today");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() =>
      expect(mocks.createTaskProject).toHaveBeenCalledWith(
        expect.objectContaining({ listId: secondId, name: "From Today" }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(view.location.value).toBe("/tasks?view=today");
    await browser.click(within(sidebar).getByRole("button", { name: "Work options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Archive list" }));
    expect(screen.getByRole("dialog", { name: "Archive Work?" })).toBeInTheDocument();
    expect(mocks.archiveTaskList).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.archiveTaskList).not.toHaveBeenCalled();
    expect(
      within(sidebar).queryByRole("button", { name: "Inbox options" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Edit list" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Archive list" })).not.toBeInTheDocument();
    await browser.keyboard("{Escape}");
    view.unmount();
  });

  it("applies task date presets and removes chips without losing scope or search", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}&q=draft`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.queryByLabelText("Deadline after")).not.toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Deadline", { exact: true }), "tomorrow");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual(
        expect.objectContaining({
          listId: secondId,
          query: "draft",
          dueAfter: "2026-07-14T00:00:00.000Z",
          dueBefore: "2026-07-14T23:59:59.999Z",
        }),
      ),
    );
    await browser.click(screen.getByRole("button", { name: /^Remove Deadline: Tomorrow/ }));
    expect(view.location.value).toContain(`list=${secondId}`);
    expect(view.location.value).toContain("q=draft");
    expect(view.location.value).not.toContain("dueAfter");
    expect(view.location.value).not.toContain("dueBefore");
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Reserved time"), "scheduled");
    expect(screen.getByLabelText("Reserved time")).toHaveValue("scheduled");
    await browser.click(screen.getByRole("button", { name: "Advanced" }));
    expect(screen.getByLabelText("Reserved after")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Clear" }));
    expect(new URLSearchParams(view.location.value.split("?")[1])).toEqual(
      new URLSearchParams(`list=${secondId}&q=draft`),
    );
    view.unmount();
  });

  it("keeps task rows concise and confirms trash with revision-guarded recovery", async () => {
    const browser = userEvent.setup();
    mocks.trashTask.mockResolvedValueOnce({ ...task, deletedAt: now, revision: 4 });
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    expect(screen.queryByText("Keep it concise")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Task tags")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Draft brief options" }));
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    const confirmation = screen.getByRole("dialog", { name: "Move item to Trash?" });
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(within(confirmation).getByRole("button", { name: "Cancel" }));
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Draft brief options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, deletedAt: now, revision: 4 }],
      nextCursor: null,
    });
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    await waitFor(() =>
      expect(mocks.trashTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    await browser.click(screen.getByRole("link", { name: "Trash" }));
    await browser.click(await screen.findByRole("button", { name: "Draft brief options" }));
    screen.getByRole("menuitem", { name: "Restore" }).focus();
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.restoreTask).toHaveBeenCalledWith(task.id, { expectedRevision: 4 }),
    );
    view.unmount();
  });

  it("keeps saved Tasks display defaults out of ordinary scope-navigation URLs", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await browser.click(await screen.findByRole("button", { name: "Tasks view: Inbox" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Upcoming" }));
    expect(view.location.value).toBe("/tasks?view=upcoming");
  });

  it("reaches Reminders through All and the shared Type filter", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    const related = within(taskSidebar).getByRole("navigation", {
      name: "Task views",
    });
    const all = within(related).getByRole("link", { name: "All" });
    expect(all).toHaveAttribute("href", "/tasks?view=all");
    await browser.click(all);
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(view.location.value).toBe("/tasks?view=all&kind=reminder");
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasks view: All tasks" })).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Tasks page controls" }),
    ).not.toBeInTheDocument();
  });

  it("opens exact Task URLs and applies lifecycle and timing filters from the workspace", async () => {
    const browser = userEvent.setup();
    const direct = setup(`/tasks?task=${task.id}`);
    expect(await screen.findByRole("dialog", { name: "Refine task" })).toBeInTheDocument();
    expect(direct.location.value).toBe(`/tasks?task=${task.id}`);
    await browser.click(screen.getByText("Record details"));
    expect(screen.getByText("Revision").nextElementSibling).toHaveTextContent("3");
    await browser.click(screen.getByRole("button", { name: "Close" }));
    direct.unmount();

    const filtered = setup("/tasks");
    await screen.findByText("Draft brief");
    const controls = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(controls).getByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).queryByRole("button", { name: "Filters" }),
    ).not.toBeInTheDocument();
    await browser.click(within(controls).getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Task filters" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Advanced" }));
    fireEvent.change(screen.getByLabelText("Deadline after"), {
      target: { value: "2026-07-13T09:00" },
    });
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual({
        sort: "default",
        group: "none",
        dueAfter: "2026-07-13T09:00:00.000Z",
        status: "completed",
        view: "all",
        kind: "task",
        limit: 50,
        listId: id,
      }),
    );
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Task filters" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Filters (2)" }));
    await browser.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(filtered.location.value).toBe("/tasks"));
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    filtered.unmount();

    const systemView = setup("/tasks?view=today&lifecycle=completed");
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(systemView.location.value).toBe("/tasks?view=today&status=completed"),
    );
    await browser.click(screen.getByRole("button", { name: "Filters (1)" }));
    expect(screen.getByLabelText("Show")).toHaveValue("completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(systemView.location.value).toBe("/tasks?view=today&status=completed");
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      limit: 50,
      view: "today",
      status: "completed",
    });
    systemView.unmount();
  });

  it("requires an explicit Tasks move confirmation when a List change detaches a Project", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 7,
    });
    mocks.moveTask.mockResolvedValueOnce({
      ...placedTask,
      listId: id,
      projectId: null,
      revision: 4,
    });
    setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    expect(screen.getByLabelText("Project")).toHaveValue("");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByRole("heading", { name: "Move Task without its Project?" }),
    ).toBeInTheDocument();
    expect(mocks.moveTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move and detach Project" }));
    await waitFor(() =>
      expect(mocks.moveTask).toHaveBeenCalledWith(task.id, {
        destinationListId: id,
        destinationProjectId: null,
        expectedRevision: 7,
        previewToken: "detach-preview",
      }),
    );
    expect(mocks.updateTask).toHaveBeenCalledWith(
      task.id,
      expect.objectContaining({ expectedRevision: 4 }),
    );
  });

  it("recovers Tasks content updates after a move commits without moving twice", async () => {
    const browser = userEvent.setup();
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: secondId,
      destinationListRevision: 4,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: null,
      previewToken: "content-retry-preview",
      sourceListId: id,
      sourceListRevision: 2,
      sourceProjectId: null,
      taskId: task.id,
      taskRevision: 3,
    });
    mocks.moveTask.mockResolvedValueOnce({ ...task, listId: secondId, revision: 4 });
    mocks.updateTask.mockRejectedValueOnce(new Error("Task content update failed after move"));
    const view = setup("/tasks");
    const invalidateQueries = vi.spyOn(view.queryClient, "invalidateQueries");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), secondId);
    await browser.clear(screen.getByLabelText("Task"));
    await browser.type(screen.getByLabelText("Task"), "Moved draft brief");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/confirm whether we could save this task/)).toBeInTheDocument();
    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tasks"] }));
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.previewTaskMove).toHaveBeenCalledTimes(1);
    expect(mocks.moveTask).toHaveBeenCalledTimes(1);
    expect(mocks.updateTask).toHaveBeenLastCalledWith(
      task.id,
      expect.objectContaining({ expectedRevision: 4, title: "Moved draft brief" }),
    );
  });

  it("manages Tasks Lists and Projects with API-authored conflict choices", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(sidebar).queryByRole("button", { name: "Manage Inbox" })).not.toBeInTheDocument();

    await openTaskCreation(browser, "List");
    mocks.createTaskList.mockRejectedValueOnce(
      new Error("That name is reserved for a system View."),
    );
    await browser.type(screen.getByLabelText("Name"), "Today");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(await screen.findByText(/confirm whether we could save this list/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    await openTaskCreation(browser, "List");
    mocks.createTaskList.mockRejectedValueOnce(new Error("A List named Work already exists."));
    await browser.type(screen.getByLabelText("Name"), "Work");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(
      (await screen.findAllByText(/confirm whether we could save this (list|project)/)).at(-1),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    const listFetchesBeforeCreate = mocks.listTaskLists.mock.calls.length;
    await openTaskCreation(browser, "List");
    await browser.type(screen.getByLabelText("Name"), "Personal");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    await waitFor(() =>
      expect(mocks.createTaskList).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: "Personal" }),
      ),
    );
    await waitFor(() =>
      expect(mocks.listTaskLists.mock.calls.length).toBeGreaterThan(listFetchesBeforeCreate),
    );

    await openTaskContainer(browser, "Work");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Work updated");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateTaskList).toHaveBeenCalledWith(
        secondId,
        expect.objectContaining({ expectedRevision: 4, name: "Work updated" }),
      ),
    );

    const listConflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    mocks.archiveTaskList.mockRejectedValueOnce(
      new ApiClientError({
        code: listConflict.code,
        details: listConflict,
        message: "Choose what happens to active contents.",
        status: 409,
      }),
    );
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    expect(await screen.findByText(/1 open Projects and 3 open Tasks/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Move them to another List or archive the List and its contents together.",
    );
    expect(screen.getByRole("button", { name: "Move active contents" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Archive contents together" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move active contents" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        destinationListId: id,
        expectedRevision: 9,
        resolution: "move_active_contents",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await openTaskCreation(browser, "Project");
    mocks.createTaskProject.mockRejectedValueOnce(
      new Error("A Project named Launch already exists."),
    );
    await browser.type(screen.getByLabelText("Name"), "Launch");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(
      (await screen.findAllByText(/confirm whether we could save this (list|project)/)).at(-1),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    const projectFetchesBeforeCreate = mocks.listTaskProjects.mock.calls.length;
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "Quarterly reset");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() =>
      expect(mocks.createTaskProject).toHaveBeenCalledWith(
        expect.objectContaining({ listId: secondId, name: "Quarterly reset" }),
      ),
    );
    await waitFor(() =>
      expect(mocks.listTaskProjects.mock.calls.length).toBeGreaterThan(projectFetchesBeforeCreate),
    );

    await openTaskContainer(browser, "Launch");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Launch updated");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateTaskProject).toHaveBeenCalledWith(
        thirdId,
        expect.objectContaining({ expectedRevision: 5, name: "Launch updated" }),
      ),
    );

    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText("3 Tasks will move")).toBeInTheDocument();
    expect(mocks.moveTaskProject).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move Project and Tasks" }));
    await waitFor(() =>
      expect(mocks.moveTaskProject).toHaveBeenCalledWith(thirdId, {
        destinationListId: id,
        expectedRevision: 5,
        previewToken: "project-move-preview",
      }),
    );
    view.unmount();

    const completionConflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: {
        destinationList: null,
        project: 8,
        sourceList: 4,
        task: null,
      },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: completionConflict.code,
        details: completionConflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const conflictView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    expect(await screen.findByText(/The Project has 2 open Tasks/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Complete open Tasks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel open Tasks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move open Tasks" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep Project open" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Complete open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "complete_open_tasks",
      }),
    );
    conflictView.unmount();

    const cancelView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Cancel Project" }));
    await waitFor(() =>
      expect(mocks.cancelTaskProject).toHaveBeenCalledWith(thirdId, { expectedRevision: 5 }),
    );
    cancelView.unmount();

    const archiveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Archive Project" }));
    await waitFor(() =>
      expect(mocks.archiveTaskProject).toHaveBeenCalledWith(thirdId, { expectedRevision: 5 }),
    );
    archiveView.unmount();
  }, 20_000);
});
