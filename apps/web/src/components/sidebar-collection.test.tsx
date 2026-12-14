// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { vi } from "vitest";
import { ListChecksIcon } from "./icons";
import { SidebarCards } from "./sidebar-cards";
import { SidebarCollection } from "./sidebar-collection";
import { SidebarProvider } from "./ui/sidebar";
import { TooltipProvider } from "./ui/tooltip";

const items = ["a", "b", "c", "d", "e"].map((id) => ({
  id,
  label: `Private ${id}`,
  to: `/${id}`,
  icon: ListChecksIcon,
  paused: id === "b",
  unread: id === "d",
}));

function frame(selected: string | null, owner = "one", mail = false) {
  return (
    <MemoryRouter>
      <TooltipProvider>
        <SidebarProvider>
          <SidebarCards enabled ownerId={owner}>
            <SidebarCollection
              selected={selected}
              items={items}
              kind={mail ? "mail" : "lists"}
              onNavigate={() => {}}
              pinnedIds={["missing", "b", "b"]}
            />
          </SidebarCards>
        </SidebarProvider>
      </TooltipProvider>
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("deduplicates pinned items and marks up to three last visits without persisting titles", () => {
  const { rerender } = render(frame("b"));
  for (const id of ["a", "d", "e", "c", "d"]) rerender(frame(id));
  const rows = screen.getAllByRole("link");
  expect(rows.map((link) => link.textContent)).toEqual([
    "Private b",
    "Private d",
    "Private c",
    "Private e",
    "Private a",
  ]);
  expect(rows[0]).toHaveAttribute("aria-description", "Pinned, Paused");
  expect(rows[1]).toHaveAttribute("aria-description", "Recently opened, Unread");
  expect(rows[1]).toHaveAttribute("aria-current", "page");
  expect(rows[4]).not.toHaveAttribute("aria-description");
  expect(JSON.stringify(localStorage)).not.toContain("Private");
  rerender(frame("missing"));
  expect(screen.queryByRole("link", { current: "page" })).toBeNull();
});

it("keeps mail pins and disclosure specific to the account and collection", async () => {
  const user = userEvent.setup();
  const { rerender } = render(frame("d", "one", true));
  const toggle = () => screen.getByRole("button", { name: "Mail lists" });
  await user.click(screen.getByRole("button", { name: "Pin Private d" }));
  await user.click(toggle());
  expect(toggle()).toHaveAttribute("aria-expanded", "false");
  rerender(frame(null, "two", true));
  expect(toggle()).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("link", { name: "Private d" })).toHaveAttribute(
    "aria-description",
    "Unread",
  );
  rerender(frame(null));
  expect(screen.getByRole("button", { name: "Lists" })).toHaveAttribute("aria-expanded", "true");
  rerender(frame(null, "one", true));
  expect(toggle()).toHaveAttribute("aria-expanded", "false");
  await user.click(toggle());
  expect(screen.getAllByRole("link")[0]).toHaveAttribute("aria-description", "Pinned, Unread");
  await user.click(screen.getByRole("button", { name: "Unpin Private d" }));
  expect(screen.getAllByRole("link")[0]).toHaveAttribute(
    "aria-description",
    "Recently opened, Unread",
  );
});

it("recovers from corrupt storage and reports a failed change through Sonner only", async () => {
  const user = userEvent.setup();
  vi.spyOn(Storage.prototype, "getItem").mockReturnValue("{");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw Error("quota");
  });
  const error = vi.spyOn(toast, "error").mockReturnValue("error");
  render(frame(null));
  expect(error).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Lists" }));
  expect(error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/save sidebar preferences/)).toBeNull();
});
