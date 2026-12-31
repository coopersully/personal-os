// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { MessageBody } from "./message-body";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const open = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({
    children,
    accessibilityRole,
    onPress,
  }: PropsWithChildren<{ accessibilityRole?: string; onPress?: () => void }>) =>
    accessibilityRole === "link" ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : accessibilityRole === "header" ? (
      <h3>{children}</h3>
    ) : (
      <span>{children}</span>
    ),
  Pressable: ({ children, onPress }: PropsWithChildren<{ onPress?: () => void }>) => (
    <button type="button" onClick={onPress}>
      {typeof children === "function" ? null : children}
    </button>
  ),
  Platform: { OS: "ios" },
  Linking: { openURL: open },
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));
vi.mock("../../theme", () => ({
  useTheme: () => ({}),
  textStyle: {},
  tabular: {},
  withAlpha: () => "",
}));

it("renders headings, tables and code in native messages and opens only safe links", () => {
  const text =
    "# Friday\n\n| Task | Time |\n| --- | --- |\n| **Review** | 3:30 |\n\n`ready` [Calendar](https://example.test/calendar) [Unsafe](javascript:alert)";
  render(<MessageBody text={text} mine={false} color="black" />);
  expect(screen.getByRole("heading").textContent).toBe("Friday");
  // A name and its answer sit on one line.
  expect(screen.getByText("Review").closest("div")?.textContent).toBe("Review3:30");
  expect(screen.getByText("ready")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button"));
  expect(open).toHaveBeenCalledWith("https://example.test/calendar");
});
it("folds a long earlier reply and opens it in place", () => {
  const text = [1, 2, 3].map((n) => `Part ${n} ${"word ".repeat(60)}`).join("\n\n");
  const view = render(<MessageBody text={text} mine={false} color="black" brief />);
  expect(screen.queryByText(/Part 3/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(screen.getByText(/Part 3/)).toBeVisible();
  view.rerender(<MessageBody key="whole" text={text} mine={false} color="black" />);
  expect(screen.queryByRole("button")).toBeNull();
});
it("keeps authored user text literal", () => {
  render(<MessageBody text="**My words**" mine color="black" />);
  expect(screen.getByText("**My words**")).toBeTruthy();
});

it("keeps checklists, numbered steps, quotations and code readable on native screens", () => {
  const text = [
    "### Agenda",
    "",
    "> *Prepare* and ~~postpone~~",
    "",
    "- [x] Book room",
    "- [ ] Send invites",
    "- Add notes",
    "",
    "3. Meet",
    "4. Wrap up",
    "",
    "---",
    "",
    "```text",
    "result = 42",
    "```",
  ].join("\n");
  render(<MessageBody text={text} mine={false} color="black" />);
  expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
  for (const label of ["Prepare", "postpone", "☑", "☐", "•", "3.", "4.", "result = 42"]) {
    expect(screen.getByText(label)).toBeVisible();
  }
});
it("resolves reference links, keeps image descriptions and reports external-open failures", async () => {
  const { toast } = await import("sonner-native");
  open.mockRejectedValueOnce(Error("offline"));
  const text =
    "[Contact][mail] and [Local](relative)\n\n![Forecast][map]\n\n[mail]: mailto:team@example.test\n[map]: https://example.test/map.png";
  render(<MessageBody text={text} mine={false} color="black" />);
  expect(screen.getByText("Forecast")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Local" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Contact" }));
  expect(open).toHaveBeenCalledWith("mailto:team@example.test");
  await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn’t open this link."));
});

it("keeps hard breaks, inline images and header-only tables while dropping raw HTML tags", () => {
  const text = [
    "First line\\",
    "Second line <kbd>secret</kbd> ![Chart](https://example.test/chart.png) see[^1]",
    "",
    "| Owner | Status | Notes |",
    "| --- | --- | --- |",
    "",
    "| Step | Done | Notes |",
    "| --- | --- | --- |",
    "| Draft | yes | extra |",
    "",
    "[^1]: Footnote body",
  ].join("\n");
  const { container } = render(<MessageBody text={text} mine={false} color="black" />);
  expect(container.textContent).toContain("First line\nSecond line");
  expect(screen.getByText("Chart", { exact: false })).toBeVisible();
  // Raw tags are dropped; the words between them stay readable.
  expect(container.textContent).toContain("Second line secret");
  expect(container.textContent).not.toContain("<kbd>");
  expect(container.textContent).toContain("Owner · Status · Notes");
  expect(screen.getByText("Step:").parentElement?.textContent).toBe("Step: Draft");
  expect(container.textContent).toContain("extra");
});
