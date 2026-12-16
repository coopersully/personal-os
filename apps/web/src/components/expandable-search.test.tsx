// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { FilterOptions } from "./filter-options";
import { PageSearch } from "./page-search";

afterEach(() => vi.unstubAllGlobals());

function Search() {
  const [value, setValue] = useState("");
  return (
    <PageSearch
      label="Find rows"
      value={value}
      onClear={() => setValue("")}
      onChange={(event) => setValue(event.target.value)}
    />
  );
}

it("keeps slash for typing and ignores composing, modified and modal shortcuts", async () => {
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage: vi.fn() } } });
  const user = userEvent.setup();
  const { container } = render(<Search />);
  const trigger = screen.getByRole("button", { name: "Find rows" });
  const host = container.querySelector("search");
  if (!host) throw new Error("Missing search");
  expect(fireEvent.keyDown(window, { key: "/" })).toBe(true);
  vi.spyOn(host, "getClientRects").mockReturnValue([
    new DOMRect(0, 0, 36, 36),
  ] as unknown as DOMRectList);
  const modal = document.createElement("div");
  modal.setAttribute("role", "dialog");
  modal.dataset.state = "open";
  host.append(modal);
  expect(fireEvent.keyDown(window, { key: "/" })).toBe(true);
  modal.remove();
  expect(fireEvent.keyDown(window, { key: "/", isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(window, { key: "/", ctrlKey: true })).toBe(true);
  expect(fireEvent.keyDown(window, { key: "/" })).toBe(false);
  const input = screen.getByRole("textbox", { name: "Find rows" });
  expect(input).toHaveFocus();
  await user.keyboard("a/b");
  expect(input).toHaveValue("a/b");
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  fireEvent.keyDown(window, { key: "f", code: "KeyF", metaKey: true, altKey: true });
  await user.keyboard("c");
  expect(input).toHaveValue("c");
  await user.keyboard("{Escape}");
  expect(input).toHaveValue("");
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Close search" }));
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.tab();
  await user.tab();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});

it("navigates filtered choices by keyboard and handles no match and IME input", async () => {
  const choose = vi.fn();
  const user = userEvent.setup();
  render(
    <FilterOptions
      label="Priority"
      choices={[
        ["", "Any priority"],
        ["low", "Low"],
        ["high", "High"],
      ]}
      multiple
      selected={["high"]}
      choose={choose}
    />,
  );
  const input = screen.getByRole("combobox");
  await user.type(input, "missing{ArrowDown}{Enter}");
  expect(screen.getByText("No matching choices")).toBeInTheDocument();
  await user.clear(input);
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(choose).not.toHaveBeenCalled();
  await user.keyboard("{ArrowUp}{Shift>}{Enter}{/Shift}");
  expect(choose).toHaveBeenLastCalledWith("high", false);
  expect(input).toHaveFocus();
  await user.keyboard("{ArrowDown}{Enter}");
  expect(choose).toHaveBeenLastCalledWith("low", true);
  await user.click(screen.getByRole("option", { name: "Any priority" }));
  expect(choose).toHaveBeenLastCalledWith("", false);
});
