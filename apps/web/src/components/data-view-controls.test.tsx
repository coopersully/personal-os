// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  DataChoice,
  FilterBar,
  FilterBubbles,
  FilterChip,
  FilterTrigger,
  SearchDataControls,
} from "./data-view-controls";

import { InputGroup, InputGroupInput } from "./ui/input-group";

afterEach(cleanup);
it("shows inactive plus triggers and checked choices using the shared menu", async () => {
  const change = vi.fn();
  render(
    <DataChoice
      label="Status"
      value="all"
      active={false}
      choices={[
        ["all", "All Statuses"],
        ["done", "Done"],
      ]}
      onChange={change}
    />,
  );
  expect(screen.getByRole("button", { name: "Status: All Statuses" })).toHaveAttribute(
    "data-filter-active",
    "false",
  );
  await userEvent.click(screen.getByRole("button", { name: "Status: All Statuses" }));
  await userEvent.click(screen.getByRole("menuitemradio", { name: "Done" }));
  expect(change).toHaveBeenCalledWith("done");
});
it("orders active controls first and keeps an unbounded filter list searchable behind More", async () => {
  const filters = Array.from({ length: 8 }, (_, index) => ({
    id: String(index),
    label: `Criterion ${index}`,
    active: index === 7,
    control: (
      <FilterTrigger
        label={`Criterion ${index}`}
        aria-label={`Criterion ${index}`}
        active={index === 7}
      />
    ),
  }));
  render(<FilterBar filters={filters} />);
  const controls = screen.getByRole("group", { name: "Filters and sorting" });
  expect(within(controls).getAllByRole("button")[0]).toHaveAccessibleName("Criterion 7");
  expect(screen.queryByRole("button", { name: "Criterion 6" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "More filters" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Find a filter" }), "Criterion 6");
  const dialog = screen.getByRole("dialog", { name: "Filters" });
  expect(within(dialog).getByRole("button", { name: "Criterion 6" })).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: "Criterion 7" })).not.toBeInTheDocument();
});

it("appends icon controls to search while retaining readable filter-dialog choices", async () => {
  render(
    <InputGroup>
      <InputGroupInput aria-label="Search records" />
      <SearchDataControls>
        <FilterBar
          collapsed
          filters={[
            {
              id: "status",
              label: "Status",
              active: true,
              control: (
                <DataChoice
                  label="Status"
                  value="done"
                  choices={[
                    ["all", "All Statuses"],
                    ["done", "Done"],
                  ]}
                  onChange={() => {}}
                />
              ),
            },
          ]}
        >
          <DataChoice
            label="Sort"
            value="oldest"
            choices={[
              ["newest", "Newest First"],
              ["oldest", "Oldest First"],
            ]}
            sorting
            onChange={() => {}}
          />
        </FilterBar>
      </SearchDataControls>
    </InputGroup>,
  );
  const input = screen.getByRole("textbox", { name: "Search records" });
  const group = input.closest('[data-slot="input-group"]');
  expect(group).toContainElement(screen.getByRole("button", { name: "Filters" }));
  expect(
    screen.getByRole("button", { name: "Sort: Oldest First" }).querySelector('[data-slot="badge"]'),
  ).toHaveTextContent("1");
  await userEvent.click(screen.getByRole("button", { name: "Filters" }));
  const dialog = screen.getByRole("dialog", { name: "Filters" });
  expect(
    within(within(dialog).getByRole("button", { name: "Status: Done" })).getByText("Done"),
  ).not.toHaveClass("sr-only");
});

it("wraps keyboard focus around available filters and sorting and brings the new selection into view", async () => {
  const user = userEvent.setup();
  const buttons = (active: boolean) => (
    <FilterBubbles
      filters={["Account", "Type", "Status"].map((label, i) => ({
        id: label,
        label,
        active: active && i === 2,
        all: i === 0,
        control: (
          <button type="button" disabled={i === 1}>
            {label}
          </button>
        ),
      }))}
    >
      <button type="button">Sort</button>
    </FilterBubbles>
  );
  const view = render(buttons(false));
  const get = (name: string) => screen.getByRole("button", { name });
  get("Account").focus();
  await user.keyboard("{ArrowLeft}");
  expect(get("Sort")).toHaveFocus();
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(get("Status")).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(get("Status")).toHaveFocus();
  const strip = view.container.querySelector<HTMLElement>(".filter-bubbles__strip");
  if (!strip) throw Error("No horizontal filter strip");
  strip.scrollTo = vi.fn();
  view.rerender(buttons(true));
  expect(screen.getAllByRole("button")[0]).toBe(get("Status"));
  expect(strip.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 0 }));
  view.rerender(buttons(true));
  expect(strip.scrollTo).toHaveBeenCalledOnce();
});
it("keeps saved filter removal accessible with default and custom names", async () => {
  const onRemove = vi.fn();
  render(
    <>
      <FilterChip label="Overdue" onRemove={onRemove} />
      <FilterChip label="Food" aria-label="Clear category" onRemove={onRemove} />
    </>,
  );
  for (const name of ["Remove Overdue", "Clear category"])
    await userEvent.click(screen.getByRole("button", { name }));
  expect(onRemove).toHaveBeenCalledTimes(2);
});
