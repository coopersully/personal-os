// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { SidebarCards } from "@/components/sidebar-cards";
import { SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MailSidebar } from "./mail";

const api = vi.hoisted(() => ({
  getMailNavigationCounts: async () => ({}),
  listConnectors: vi.fn(),
  listMailboxes: vi.fn(),
  getManagedMailHostSetup: async () => ({ schedules: [] }),
  getManagedMailState: vi.fn(),
}));
vi.mock("../../api.js", () => ({ api }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), dismiss: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("retries missing mailboxes even while retained accounts have a failed refresh", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["connectors"], []);
  api.listConnectors.mockRejectedValue(new Error("accounts offline"));
  api.listMailboxes.mockRejectedValueOnce(new Error("mailboxes offline")).mockResolvedValue([]);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <TooltipProvider>
          <SidebarProvider>
            <MailSidebar onNavigate={() => {}} />
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Couldn’t load mailboxes.", expect.any(Object)),
  );
  expect(client.getQueryState(["connectors"])?.status).toBe("error");
  const nav = screen.getByRole("navigation", { name: "Mailboxes" });
  expect(nav).not.toHaveTextContent(/Couldn’t/);
  expect(nav.querySelector('[data-slot="empty"]')).toBeNull();
  const action = vi
    .mocked(toast.error)
    .mock.calls.find(([message]) => message === "Couldn’t load mailboxes.")?.[1]?.action;
  if (!action || typeof action !== "object" || !("onClick" in action))
    throw new Error("Missing mailbox retry");
  render(
    <button type="button" onClick={action.onClick}>
      Retry missing mailboxes
    </button>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry missing mailboxes" }));
  await waitFor(() => expect(api.listMailboxes).toHaveBeenCalledTimes(2));
  expect(api.listConnectors).toHaveBeenCalledOnce();
  expect(await screen.findByText(/Connect a mailbox in Settings/)).toBeInTheDocument();
});

it("recovers managed lists in place and selects only the requested destination", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  api.listConnectors.mockResolvedValue([{ mailEnabled: true }]);
  api.listMailboxes.mockResolvedValue([]);
  api.getManagedMailState.mockRejectedValueOnce(Error("offline")).mockResolvedValue({
    lists: [
      { id: "private", title: "Trips", kind: "custom", enabled: false },
      { id: "news", title: "News", kind: "digest", enabled: false },
      { id: "other", title: "Orders", kind: "custom", enabled: true, read: true },
    ],
  });
  const frame = (url: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter key={url} initialEntries={[url]}>
        <TooltipProvider>
          <SidebarProvider>
            <SidebarCards ownerId="mail-test" enabled>
              <MailSidebar onNavigate={() => {}} />
            </SidebarCards>
          </SidebarProvider>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(frame("/mail"));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Couldn’t load mail lists.", expect.any(Object)),
  );
  expect(screen.queryByText("Couldn’t load mail lists.")).toBeNull();
  await client.refetchQueries({ queryKey: ["managed-mail-state"] });
  expect(await screen.findByRole("link", { name: "Trips" })).toHaveAttribute(
    "aria-description",
    "Paused",
  );
  expect(screen.queryByRole("link", { name: "News" })).toBeNull();
  rerender(frame("/mail?managed=lists&list=other"));
  expect(screen.getByRole("link", { current: "page" })).toHaveAccessibleName("Orders");
  expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
    "aria-description",
    "Recently opened",
  );
  client.clear();
  localStorage.clear();
});
