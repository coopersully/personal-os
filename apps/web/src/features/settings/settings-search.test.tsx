// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { PaintBrushIcon, SparklesIcon, UserIcon } from "@/components/icons";
import {
  ResponsiveDialog,
  ResponsiveDialogClose,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@/components/responsive-dialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { memorySettingsSection } from "./manifest.js";
import { SettingsSearch } from "./settings-search.js";

function Location() {
  return <output aria-label="Location">{useLocation().search}</output>;
}
function setup(interruptible = false) {
  render(
    <MemoryRouter initialEntries={["/settings?page=rituals"]}>
      <TooltipProvider>
        <SettingsSearch
          groups={[
            { label: "Account", items: [{ id: "profile", label: "Account", icon: UserIcon }] },
            {
              label: "Personal",
              items: [
                memorySettingsSection,
                { id: "rituals", label: "Rituals", icon: SparklesIcon },
              ],
            },
            {
              label: "Experience",
              items: [{ id: "notifications", label: "Notifications", icon: PaintBrushIcon }],
            },
          ]}
        />
        {interruptible ? (
          <ResponsiveDialog>
            <ResponsiveDialogTrigger asChild>
              <button type="button">Open interruption</button>
            </ResponsiveDialogTrigger>
            <ResponsiveDialogContent aria-describedby={undefined}>
              <ResponsiveDialogTitle>Temporary interruption</ResponsiveDialogTitle>
              <ResponsiveDialogClose asChild>
                <button type="button">Finish interruption</button>
              </ResponsiveDialogClose>
            </ResponsiveDialogContent>
          </ResponsiveDialog>
        ) : null}
        <Location />
      </TooltipProvider>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe("Settings search", () => {
  it("preserves the search draft while a modal takes focus and after returning", async () => {
    const user = setup(true);
    const input = screen.getByRole("searchbox", { name: "Search settings" });
    await user.type(input, "time zone");
    expect(screen.getByRole("navigation", { name: "Settings search results" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Open interruption" }));
    const dialog = await screen.findByRole("dialog", { name: "Temporary interruption" });
    await waitFor(() =>
      expect(within(dialog).getByRole("button", { name: "Finish interruption" })).toHaveFocus(),
    );
    expect(input).toHaveValue("time zone");
    await user.click(within(dialog).getByRole("button", { name: "Finish interruption" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(input);
    expect(input).toHaveValue("time zone");
    const results = screen.getByRole("navigation", { name: "Settings search results" });
    expect(within(results).getByRole("link", { name: /^Account Your/ })).toBeInTheDocument();
    expect(
      within(results).queryByRole("link", { name: /^Notifications Control/ }),
    ).not.toBeInTheDocument();
  });

  it("moves from the search field into results with the keyboard and opens the destination", async () => {
    const user = setup();
    const input = screen.getByRole("searchbox", { name: "Search settings" });
    await user.type(input, "working hours");
    const results = screen.getByRole("navigation", { name: "Settings search results" });
    await user.keyboard("{ArrowDown}");
    expect(within(results).getAllByRole("link")[0]).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByLabelText("Location")).toHaveTextContent("field=profile%3Aday-end");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("finds preferences across sections by topic and navigates without retaining the search", async () => {
    const user = setup();
    await user.click(screen.getByRole("searchbox", { name: "Search settings" }));
    const input = screen.getByRole("searchbox", { name: "Search settings" });
    expect(input).toHaveFocus();
    await user.type(input, "time zone");
    const results = screen.getByRole("navigation", { name: "Settings search results" });
    expect(within(results).getByRole("link", { name: /^Account Your/ })).toBeInTheDocument();
    expect(within(results).getByRole("link", { name: /^Rituals Shape/ })).toBeInTheDocument();
    expect(
      within(results).queryByRole("link", { name: /^Notifications Control/ }),
    ).not.toBeInTheDocument();
    await user.click(within(results).getByRole("link", { name: /^Account Your/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Location")).toHaveTextContent("?page=profile");
    await user.click(screen.getByRole("searchbox", { name: "Search settings" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });
  it("finds Memory by its tags, conflicts and Trash", async () => {
    const user = setup();
    await user.click(screen.getByRole("searchbox", { name: "Search settings" }));
    for (const term of ["trash", "tags", "conflicts"]) {
      await user.clear(screen.getByRole("searchbox"));
      await user.type(screen.getByRole("searchbox"), term);
      const results = screen.getByRole("navigation", { name: "Settings search results" });
      expect(within(results).getByRole("link", { name: /^Memory Review/ })).toHaveAttribute(
        "href",
        "/settings?page=memory",
      );
    }
    await user.click(screen.getByRole("link", { name: /^Memory Review/ }));
    expect(screen.getByLabelText("Location")).toHaveTextContent("?page=memory");
  });
  it("returns individual fields with a canonical field destination", async () => {
    const user = setup();
    await user.click(screen.getByRole("searchbox", { name: "Search settings" }));
    await user.type(screen.getByRole("searchbox"), "working hours");
    const start = screen.getByRole("link", { name: "Day start Account" });
    expect(start).toHaveAttribute("href", "/settings?page=profile&field=profile%3Aday-start");
    expect(screen.getByRole("link", { name: "Day end Account" })).toBeInTheDocument();
    await user.click(start);
    expect(screen.getByLabelText("Location")).toHaveTextContent("field=profile%3Aday-start");
  });
  it("keeps unavailable sections out and supports no results and keyboard dismissal", async () => {
    const user = setup();
    const trigger = screen.getByRole("searchbox", { name: "Search settings" });
    await user.click(trigger);
    await user.type(screen.getByRole("searchbox"), "invitations");
    expect(
      within(screen.getByRole("navigation", { name: "Settings search results" })).getByRole(
        "status",
      ),
    ).toHaveTextContent("No settings found");
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "ALERTS");
    expect(screen.getByRole("link", { name: /^Notifications Control/ })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
