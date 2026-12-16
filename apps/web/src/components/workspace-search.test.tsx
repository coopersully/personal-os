// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { WorkspaceSearch, workspaceViewPath } from "./workspace-search.js";

describe("WorkspaceSearch", () => {
  it("keeps the search term in the linkable q parameter", async () => {
    const browser = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/tasks?view=upcoming"]}>
        <WorkspaceSearch label="Search tasks" />
        <CurrentSearch />
      </MemoryRouter>,
    );

    const search = screen.getByRole("searchbox", { name: "Search tasks" });
    await browser.type(search, "weekly brief");
    expect(screen.getByTestId("location-search")).toHaveTextContent(
      "?view=upcoming&q=weekly+brief",
    );
    expect(search).toHaveValue("weekly brief");

    await browser.clear(search);
    expect(screen.getByTestId("location-search")).toHaveTextContent("?view=upcoming");
  });
});

function CurrentSearch() {
  const location = useLocation();
  return <output data-testid="location-search">{location.search}</output>;
}

describe("workspaceViewPath", () => {
  it("keeps only a non-blank search and the requested view", () => {
    const params = new URLSearchParams("q=launch&view=all&task=1");
    expect(workspaceViewPath("/reminders", params, "completed")).toBe(
      "/reminders?q=launch&view=completed",
    );
    expect(workspaceViewPath("/reminders", new URLSearchParams("q=%20%20"))).toBe("/reminders");
    expect(workspaceViewPath("/reminders", new URLSearchParams(), "completed")).toBe(
      "/reminders?view=completed",
    );
  });
});
