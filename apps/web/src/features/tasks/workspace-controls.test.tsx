// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { TaskList, TaskProject } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { DesktopTaskFilters } from "./desktop-filters";
import {
  WorkspaceDisplay,
  WorkspaceFilterChips,
  WorkspaceFilters,
  WorkspaceSort,
} from "./workspace-controls";

const lists = [
  { id: "inbox", name: "Inbox", kind: "inbox", availability: "active" },
  { id: "work", name: "Work", kind: "standard", availability: "active" },
] as unknown as TaskList[];
const projects = [
  { id: "launch", name: "Launch", listId: "work", lifecycle: "open", availability: "active" },
] as unknown as TaskProject[];

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname + location.search}</output>;
}

function mount(content: React.ReactNode, entry = "/tasks") {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter initialEntries={[entry]}>
        {content}
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("changes every workspace sort and display option without closing detail selection", async () => {
  const user = userEvent.setup();
  const params = new URLSearchParams("sort=unexpected&details=none");
  mount(
    <>
      <WorkspaceSort params={params} />
      <WorkspaceDisplay params={params} />
    </>,
  );
  expect(screen.getByRole("button", { name: "Sort: Recommended" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: /Sort:/ }));
  await user.click(screen.getByRole("menuitemradio", { name: "Title A–Z" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("sort=title");

  await user.click(screen.getByRole("button", { name: "Display" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Project" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("group=project");
  await user.click(screen.getByRole("button", { name: "Display" }));
  await user.click(screen.getByRole("menuitemcheckbox", { name: "Notes" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("details=notes");
});

it("validates advanced ranges and applies the global history controls", async () => {
  const user = userEvent.setup();
  const params = new URLSearchParams(
    "view=history&kind=task&list=work&project=launch&dueAfter=bad&dueBefore=2026-09-01T00:00:00.000Z",
  );
  mount(
    <WorkspaceFilters
      params={params}
      timeZone="America/New_York"
      lists={[...lists]}
      projects={[...projects]}
    />,
  );
  await user.click(screen.getByRole("button", { name: /Filters/ }));
  expect(screen.getByRole("option", { name: "Archived context" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByRole("alert")).toHaveTextContent("valid date");

  await user.click(screen.getByRole("button", { name: "Advanced" }));
  await user.clear(screen.getByLabelText("Deadline after"));
  await user.type(screen.getByLabelText("Deadline after"), "2026-09-03T12:00");
  await user.clear(screen.getByLabelText("Deadline before"));
  await user.type(screen.getByLabelText("Deadline before"), "2026-09-02T12:00");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByRole("alert")).toHaveTextContent("must be before");

  await user.selectOptions(screen.getByLabelText("Type"), "reminder");
  expect(screen.getByLabelText("Reserved time")).toBeDisabled();
  expect(screen.getByLabelText("Tag")).toBeDisabled();
  await user.selectOptions(screen.getByLabelText("Type"), "task");
  await user.selectOptions(screen.getByLabelText("Deadline"), "tomorrow");
  await user.selectOptions(screen.getByLabelText("Reserved time"), "none");
  await user.selectOptions(screen.getByLabelText("Priority"), "low");
  await user.selectOptions(screen.getByLabelText("List"), "work");
  await user.selectOptions(screen.getByLabelText("Project"), "launch");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("priority=low");
});

it("summarizes and removes special, custom, invalid, and container filters", async () => {
  const user = userEvent.setup();
  const params = new URLSearchParams(
    "view=all&kind=reminder&status=cancelled&due=overdue&reserved=scheduled&priority=high&tag=errands&dueAfter=bad&dueBefore=2026-09-05T12:00:00.000Z&scheduledAfter=2026-09-07T12:00:00.000Z&list=missing&project=launch",
  );
  mount(
    <WorkspaceFilterChips
      params={params}
      timeZone="America/New_York"
      lists={[...lists]}
      projects={[...projects]}
    />,
  );
  expect(screen.getByRole("group", { name: "Active task filters" })).toBeVisible();
  expect(
    screen.getByRole("button", { name: /Remove Deadline: from invalid date until/ }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Remove list" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Remove Launch" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Remove list" }));
  expect(screen.getByLabelText("location")).not.toHaveTextContent("list=");
  expect(screen.getByLabelText("location")).not.toHaveTextContent("project=");
});

it("clears optional controls and covers custom date and display reversals", async () => {
  const user = userEvent.setup();
  mount(<WorkspaceDisplay params={new URLSearchParams("details=notes")} />);
  await user.click(screen.getByRole("button", { name: "Display" }));
  await user.click(screen.getByRole("menuitemcheckbox", { name: "Notes" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("details=none");

  cleanup();
  const params = new URLSearchParams(
    "view=all&kind=task&priority=high&reserved=scheduled&list=work&project=launch",
  );
  mount(
    <WorkspaceFilters
      params={params}
      timeZone="America/New_York"
      lists={[...lists]}
      projects={[...projects]}
    />,
  );
  await user.click(screen.getByRole("button", { name: /Filters/ }));
  await user.selectOptions(screen.getByLabelText("Deadline"), "custom");
  await user.clear(screen.getByLabelText("Deadline after"));
  await user.type(screen.getByLabelText("Deadline after"), "2026-09-07T09:00");
  await user.clear(screen.getByLabelText("Reserved after"));
  await user.type(screen.getByLabelText("Reserved after"), "2026-09-07T10:00");
  await user.selectOptions(screen.getByLabelText("Reserved time"), "any");
  await user.selectOptions(screen.getByLabelText("Priority"), "any");
  await user.selectOptions(screen.getByLabelText("List"), "any");
  await user.selectOptions(screen.getByLabelText("Project"), "any");
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("/tasks?view=all");
});

it("summarizes one-sided, preset, and absent ranges", () => {
  const params = new URLSearchParams(
    "view=all&dueAfter=2026-09-07T04:00:00.000Z&dueBefore=2026-09-08T03:59:59.999Z&scheduledAfter=2026-09-07T12:00:00.000Z",
  );
  mount(
    <WorkspaceFilterChips
      params={params}
      timeZone="America/New_York"
      lists={[...lists]}
      projects={[...projects]}
    />,
  );
  expect(screen.getByRole("button", { name: /Remove Deadline:/ })).toBeVisible();
  expect(screen.getByRole("button", { name: /Remove Reserved: from/ })).toBeVisible();
  cleanup();
  mount(
    <WorkspaceFilterChips
      params={new URLSearchParams()}
      timeZone="America/New_York"
      lists={[]}
      projects={[]}
    />,
  );
  expect(screen.queryByRole("group", { name: "Active task filters" })).not.toBeInTheDocument();
});

it("does not expose saved completed visibility as a removable URL filter", () => {
  mount(
    <WorkspaceFilterChips
      params={new URLSearchParams("status=open_and_completed")}
      routeParams={new URLSearchParams()}
      timeZone="UTC"
      lists={lists}
      projects={projects}
    />,
  );
  expect(screen.queryByRole("button", { name: /Remove Status/ })).not.toBeInTheDocument();
});
it("does not freeze saved completed visibility when applying another filter", async () => {
  const user = userEvent.setup();
  mount(
    <WorkspaceFilters
      params={new URLSearchParams("status=open_and_completed")}
      routeParams={new URLSearchParams()}
      timeZone="UTC"
      lists={lists}
      projects={projects}
    />,
  );
  await user.click(screen.getByRole("button", { name: /Filters/ }));
  await user.selectOptions(screen.getByLabelText("Priority"), "high");
  await user.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.getByLabelText("location")).toHaveTextContent("/tasks?priority=high");
});

function TaskViewFilters() {
  const location = useLocation();
  return (
    <DesktopTaskFilters
      params={new URLSearchParams(location.search)}
      timeZone="UTC"
      lists={lists}
      projects={projects}
    />
  );
}

it("can narrow All tasks, clear a tag and switch to reminders without leaking list filters", async () => {
  const user = userEvent.setup();
  mount(<TaskViewFilters />, "/tasks?view=all&task=1&reminder=2&sort=priority");
  const location = screen.getByLabelText("location");
  const pick = async (name: RegExp, choice: string) => {
    await user.click(screen.getByRole("button", { name }));
    const field = screen.getByRole("combobox");
    expect(field).toHaveFocus();
    await user.type(field, choice);
    await user.keyboard("{Enter}");
  };
  await pick(/^List:/, "Work");
  await pick(/^Project:/, "Launch");
  expect(location).toHaveTextContent("list=work&project=launch");
  await pick(/^Priority:/, "High");
  await pick(/^Status:/, "Open & completed");
  await user.click(screen.getByRole("button", { name: "Tag" }));
  await user.type(screen.getByRole("textbox", { name: "Tag" }), "  launch  ");
  await user.click(screen.getByRole("button", { name: "Apply" }));
  expect(location).toHaveTextContent("tag=launch");
  await user.click(screen.getByRole("button", { name: /Tag: launch/ }));
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(location).not.toHaveTextContent("tag=");
  await pick(/^Type:/, "Reminders");
  expect(location).toHaveTextContent(
    "/tasks?view=all&sort=priority&priority=high&status=open_and_completed&kind=reminder",
  );
  expect(screen.queryByRole("button", { name: /^Project:/ })).toBeNull();
  await pick(/^Type:/, "Tasks & reminders");
  expect(location).not.toHaveTextContent("kind=");
  expect(screen.getByRole("button", { name: /^List:/ })).toHaveTextContent("All");
});

it("keeps Upcoming's deadline independent of its reserved time and rejects inverted ranges", async () => {
  const user = userEvent.setup();
  mount(<TaskViewFilters />, "/tasks?view=upcoming");
  const location = screen.getByLabelText("location");
  const open = async (name: RegExp) => user.click(screen.getByRole("button", { name }));
  await open(/^Due date/);
  await user.click(screen.getByRole("option", { name: "Has a deadline" }));
  expect(location).toHaveTextContent("due=dated");
  await open(/^Reserved time/);
  const from = screen.getByLabelText("From");
  const through = screen.getByLabelText("Through");
  fireEvent.change(from, { target: { value: "2026-12-15T15:00" } });
  fireEvent.change(through, { target: { value: "2026-12-14T15:00" } });
  await open(/^Apply range$/);
  expect(through).toBeInvalid();
  expect(location).not.toHaveTextContent("scheduledAfter");
  fireEvent.input(through, { target: { value: "2026-12-16T15:00" } });
  await open(/^Apply range$/);
  expect(location).toHaveTextContent("reserved=scheduled");
  expect(location).toHaveTextContent("scheduledBefore=2026-12-16");
  await open(/^Reserved time/);
  await user.click(screen.getByRole("option", { name: "Any time" }));
  expect(location).toHaveTextContent("/tasks?view=upcoming&due=dated");
  expect(location).not.toHaveTextContent("scheduled");
  await open(/^Due date/);
  await user.click(screen.getByRole("option", { name: "Tomorrow" }));
  expect(location).toHaveTextContent("dueAfter=");
  expect(location).not.toHaveTextContent("due=dated");
});

it("keeps Today for a today deadline but moves an explicit custom range to All", async () => {
  const user = userEvent.setup();
  mount(<TaskViewFilters />, "/tasks?view=today&due=overdue&task=1&list=a&list=b");
  const location = screen.getByLabelText("location");
  const open = async () => user.click(screen.getByRole("button", { name: /^Date/ }));
  await open();
  await user.click(screen.getByRole("option", { name: "Today" }));
  expect(location).toHaveTextContent("/tasks?view=today&list=a&list=b");
  await open();
  fireEvent.change(screen.getByLabelText("Through"), { target: { value: "2026-12-23T12:30" } });
  await user.click(screen.getByRole("button", { name: "Apply range" }));
  expect(location).toHaveTextContent("view=all&list=a&list=b&dueBefore=2026-12-23");
  expect(location).not.toHaveTextContent("dueAfter");
});
it.each(["history", "trash"])("preserves a one-sided time window and tag in %s", async (view) => {
  const user = userEvent.setup();
  mount(<TaskViewFilters />, "/tasks?view=" + view);
  const location = screen.getByLabelText("location");
  await user.click(screen.getByRole("button", { name: /^Reserved time/ }));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-12-22T12:30" } });
  await user.click(screen.getByRole("button", { name: "Apply range" }));
  expect(location).toHaveTextContent("scheduledAfter=2026-12-22");
  expect(location).not.toHaveTextContent("scheduledBefore");
  await user.click(screen.getByRole("button", { name: "Tag" }));
  await user.type(screen.getByRole("textbox", { name: "Tag" }), "project{Enter}");
  expect(location).toHaveTextContent("tag=project");
  expect(location).toHaveTextContent("view=" + view);
});
