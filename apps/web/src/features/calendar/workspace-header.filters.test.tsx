// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { User } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CalendarAppBarControls } from "./workspace-header.js";

const mocks = vi.hoisted(() => ({
  getWorkspaceSettings: vi.fn(),
  updateWorkspaceSettings: vi.fn(),
}));
vi.mock("@/api", () => ({ api: mocks }));
vi.mock("@/features/desktop/glass", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/desktop/glass")>()),
  hasGlass: () => true,
}));

function Route() {
  return <output aria-label="Current route">{useLocation().search}</output>;
}

it("starts the Mac date picker on Monday and ignores deselecting the shown day", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }) as unknown as MediaQueryList,
  );
  mocks.getWorkspaceSettings.mockResolvedValue({
    revision: 0,
    preferences: { calendarView: "week", weekStartsOn: "monday" },
  });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  cache.setQueryData(["me"], { id: "owner" });
  render(
    <MemoryRouter initialEntries={["/calendar?view=week&date=2026-09-30&follow=1"]}>
      <QueryClientProvider client={cache}>
        <TooltipProvider>
          <CalendarAppBarControls
            accounts={null}
            user={{ planningTimezone: "UTC" } as User}
            onToday={() => {}}
          />
          <Route />
        </TooltipProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  const browser = userEvent.setup();
  await waitFor(() => expect(mocks.getWorkspaceSettings).toHaveBeenCalled());
  await browser.click(await screen.findByRole("button", { name: /Sep 30, 2026/ }));
  const picker = await screen.findByLabelText("Calendar date picker");
  await waitFor(() => expect(picker.querySelector("th")?.textContent).toMatch(/^Mo/));
  await browser.click(screen.getByRole("button", { name: /September 30th, 2026/ }));
  expect(screen.getByLabelText("Current route")).toHaveTextContent("follow=1");
  expect(screen.getByLabelText("Calendar date picker")).toBeInTheDocument();
});
