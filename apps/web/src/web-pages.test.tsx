// @vitest-environment jsdom
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ desktop: false, getMe: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => state.desktop, invoke: vi.fn() }));
vi.mock("./api.js", () => ({
  api: {
    getMe: state.getMe,
    listConnectors: async () => [],
    listFinanceAccounts: async () => ({ accounts: [] }),
  },
  errorMessage: String,
}));
vi.mock("./features/desktop/downloads.js", () => ({
  DesktopDownloads: ({ standalone }: { standalone?: boolean }) => (
    <p>{standalone ? "downloads page" : "downloads in Settings"}</p>
  ),
}));
vi.mock("./features/desktop/settings.js", () => ({
  DesktopSettingsPanel: ({ section }: { section: string }) => <p>{`Mac panel: ${section}`}</p>,
}));
vi.mock("./features/active-cards/settings.js", () => ({
  ActiveCardsSettings: ({ ownerId }: { ownerId: string }) => <p>{`cards for ${ownerId}`}</p>,
}));
vi.mock("./features/finances/workspace-page.js", () => ({
  FinanceWorkspacePage: ({ ownerId }: { ownerId: string }) => {
    const me = useQuery<User>({ queryKey: ["me"] });
    return <p>{`finances for ${ownerId}, ${me.data?.displayName}`}</p>;
  },
}));

import { WebPages } from "./web-pages.js";

const user = { id: "user-1", displayName: "Alex Morgan" } as User;
function Address() {
  const { pathname, search } = useLocation();
  return <output>{`${pathname}${search}`}</output>;
}
function mount(address: string, account: User | undefined = user) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { staleTime: 15_000 } } })}
    >
      <MemoryRouter initialEntries={[address]}>
        <WebPages user={account} />
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  state.desktop = false;
  state.getMe.mockReset().mockResolvedValue(user);
});

it("shows downloads without an account and nothing else", async () => {
  const view = mount("/downloads", undefined);
  expect(await screen.findByText("downloads page")).toBeVisible();
  view.unmount();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/finances"]}>
        <WebPages />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.queryByText(/finances for/)).toBeNull();
});

it("gives Finance the account the shell already read", async () => {
  mount("/finances/spending");
  expect(await screen.findByText("finances for user-1, Alex Morgan")).toBeVisible();
  expect(state.getMe).not.toHaveBeenCalled();
});

it.each([
  ["desktop", "Desktop App"],
  ["notifications", "Notifications"],
  ["pet", "Desktop Pet"],
])("opens the Mac app's %s Settings", async (page, title) => {
  state.desktop = true;
  mount(`/settings?page=${page}`);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeVisible();
  expect(await screen.findByText(`Mac panel: ${page}`)).toBeVisible();
});

it("opens one workspace's Mac notifications under Notifications", async () => {
  state.desktop = true;
  mount("/settings?page=notifications&workspace=calendar");
  expect(await screen.findByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
  expect(await screen.findByText("Mac panel: calendar")).toBeVisible();
});

it("offers a browser the download page in place of the Mac app's Settings", async () => {
  mount("/settings?page=pet");
  expect(await screen.findByText("downloads in Settings")).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("/settings?page=desktop");
});

it("opens active cards anywhere and sends an unknown page home", async () => {
  const view = mount("/settings?page=active-cards");
  expect(await screen.findByText("cards for user-1")).toBeVisible();
  view.unmount();
  mount("/elsewhere");
  await waitFor(() => expect(screen.getByRole("status")).not.toHaveTextContent("/elsewhere"));
});
