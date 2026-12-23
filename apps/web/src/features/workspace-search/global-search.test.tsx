// @vitest-environment jsdom
import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { SettingsIcon } from "@/components/icons";
import { WorkspaceAccessProvider } from "@/navigation/access";
import { GlobalSearch } from "./global-search";
import { WorkspaceFinder } from "./search";

vi.mock("../workspace-settings/preferences", () => ({
  useWorkspacePreferences: (workspace: string) =>
    workspace === "calendar"
      ? {}
      : { data: { preferences: { includeArchivedInSearch: workspace === "mail" } } },
}));
const search = () => screen.getByRole("combobox", { name: "Search nohmi" });
const button = (name: string) => screen.getByRole("button", { name });
const start = async (workspaces?: User["workspaces"]) => {
  const user = userEvent.setup();
  const onAction = vi.fn();
  function Route() {
    const { pathname, search } = useLocation();
    return (
      <output aria-label="Route">
        {pathname}
        {search}
      </output>
    );
  }
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={["/mail"]}>
        <WorkspaceAccessProvider value={workspaceAccess({ workspaces })}>
          <GlobalSearch
            owner="owner"
            current="mail"
            timeZone="America/New_York"
            settings={[
              {
                label: "Account",
                items: [{ id: "profile", label: "Profile", icon: SettingsIcon }],
              },
            ]}
            onAction={onAction}
          />
        </WorkspaceAccessProvider>
        <Route />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await user.click(button("Search nohmi"));
  expect(search()).toHaveFocus();
  return { user, onAction };
};
beforeEach(() => {
  vi.spyOn(api, "searchWorkspace").mockResolvedValue({
    items: [],
    coverage: "synced",
    nextOffset: null,
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("starts global even in Mail, searches each source with its own preference and resets on close", async () => {
  const { user } = await start();
  expect(button("All")).toHaveAttribute("aria-pressed", "true");
  expect(api.searchWorkspace).not.toHaveBeenCalled();
  await user.type(search(), "quokka");
  await screen.findByText("No matches found.");
  expect(
    vi.mocked(api.searchWorkspace).mock.calls.map(([w, p]) => [w, p.q, p.includeArchived]),
  ).toEqual([
    ["calendar", "quokka", false],
    ["tasks", "quokka", false],
    ["mail", "quokka", true],
    ["finances", "quokka", false],
  ]);
  await user.click(button("Mail"));
  await waitFor(() => expect(api.searchWorkspace).toHaveBeenCalledTimes(5));
  expect(search()).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(button("Search nohmi"));
  expect(button("All")).toHaveAttribute("aria-pressed", "true");
  expect(search()).toHaveValue("");
  await user.keyboard("{ArrowDown}{ArrowUp}{ArrowUp}{ArrowDown}{Enter}");
  expect(screen.getByLabelText("Route")).toHaveTextContent("/today");
});

it("keeps matching records from successful sources, retries failures and pages within the selected workspace", async () => {
  let fail = true;
  vi.mocked(api.searchWorkspace).mockImplementation(async (w, { limit, offset }) => {
    if (w === "mail" && fail) throw new Error("offline");
    return {
      coverage: "synced",
      nextOffset: w === "tasks" && !offset ? (limit ?? 20) : null,
      items:
        w === "tasks"
          ? [
              {
                id: "record",
                kind: "Task",
                title: offset ? "Page two" : "Trip ideas",
                href: "/tasks?view=all",
                state: null,
                preview: "packing",
              },
            ]
          : [],
      ...(w === "finances" && fail ? { unavailable: ["reviews" as const] } : {}),
    };
  });
  const { user } = await start();
  await user.type(search(), "trip");
  await screen.findByText("Trip ideas");
  await screen.findByText(/Some results unavailable in Mail, Finances/);
  vi.spyOn(toast, "loading").mockReturnValue("retry");
  const error = vi.spyOn(toast, "error").mockReturnValue("retry");
  const success = vi.spyOn(toast, "success").mockReturnValue("retry");
  await user.click(button("Retry search"));
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith("Some results are still unavailable.", { id: "retry" }),
  );
  expect(screen.queryByText("Some results are still unavailable.")).toBeNull();
  fail = false;
  await user.click(button("Retry search"));
  await waitFor(() => expect(screen.queryByText(/Some results/)).toBeNull());
  expect(api.searchWorkspace).toHaveBeenCalledTimes(8);
  expect(success).toHaveBeenCalledWith("Search updated", { id: "retry" });
  expect(screen.queryByText("Search updated")).toBeNull();
  await user.click(screen.getByText("See all Tasks results"));
  expect(button("Tasks")).toHaveAttribute("aria-pressed", "true");
  await user.click(await screen.findByRole("button", { name: "More results" }));
  await screen.findByText("Page two");
  await user.click(button("Previous results"));
  await user.click(await screen.findByText("Trip ideas"));
  expect(screen.getByLabelText("Route")).toHaveTextContent("/tasks");
});
it("does not select stale requests or mix settings and records when the scope changes", async () => {
  let signal: AbortSignal | undefined;
  vi.mocked(api.searchWorkspace).mockImplementation((_w, _p, s) => {
    signal = s;
    return new Promise(() => {});
  });
  const { user } = await start();
  await user.type(search(), "unavailable");
  await waitFor(() => expect(signal).toBeDefined());
  await user.keyboard("{Enter}{ArrowDown}");
  await user.click(button("Settings"));
  expect(signal?.aborted).toBe(true);
  await user.clear(search());
  await user.type(search(), "time zone");
  await user.click(screen.getByText("Time zone"));
  expect(screen.getByLabelText("Route")).toHaveTextContent(/settings.*profile.*field/);
});
it("opens settings, calendar dates and creation actions without making an empty record request", async () => {
  const { user, onAction } = await start();
  await user.click(button("Settings"));
  await user.click(screen.getByText("Profile"));
  expect(screen.getByLabelText("Route")).toHaveTextContent("page=profile");
  await user.click(button("Search nohmi"));
  await user.click(button("Calendar"));
  await user.type(search(), "tomorrow");
  await user.click(screen.getByText(/^Go to /));
  expect(screen.getByLabelText("Route")).toHaveTextContent("/calendar?view=day");
  await user.click(button("Search nohmi"));
  await user.click(button("Tasks"));
  await user.click(screen.getByText("New task"));
  expect(onAction).toHaveBeenCalledWith("new-task");
});
it.each(["tasks", "mail"] as const)("limits the Mac %s field to content", async (workspace) => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <WorkspaceFinder workspace={workspace} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const field = screen.getByRole("combobox");
  await user.click(field);
  expect(screen.queryByRole("button", { name: "Search result type" })).toBeNull();
  await user.type(field, "new");
  await screen.findByText("No matches found.");
  expect(api.searchWorkspace).toHaveBeenCalledWith(
    workspace,
    expect.objectContaining({ kind: "content", q: "new" }),
    expect.anything(),
  );
  expect(screen.queryByRole("option")).toBeNull();
  vi.mocked(api.searchWorkspace).mockRejectedValueOnce(new Error("offline"));
  await user.type(field, "er");
  await screen.findByText("Search is unavailable.");
});

it("finds Coordinator as a single Agent Chat destination", async () => {
  const { user } = await start();
  await user.type(search(), "Coordinator");
  const result = screen.getByRole("option", { name: "Agent Chat Coordinator" });
  expect(screen.getAllByRole("option")).toHaveLength(1);
  const reveal = vi.fn();
  window.addEventListener("nohmi-reveal-chat", reveal, { once: true });
  await user.click(result);
  expect(reveal).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Route")).toHaveTextContent("/mail");
});

it("searches only the workspaces the account can open", async () => {
  const { user } = await start(["finances"]);
  await user.type(search(), "tasks");
  await waitFor(() => expect(api.searchWorkspace).toHaveBeenCalled());
  expect(
    new Set(vi.mocked(api.searchWorkspace).mock.calls.map(([workspace]) => workspace)),
  ).toEqual(new Set(["finances"]));
  expect(screen.queryByRole("option", { name: /^Tasks/ })).not.toBeInTheDocument();
});
