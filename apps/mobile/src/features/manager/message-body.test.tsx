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
  Linking: { openURL: open },
}));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));
vi.mock("../../theme", () => ({ useTheme: () => ({}) }));

it("renders headings, tables and code in native messages and opens only safe links", () => {
  const text =
    "# Friday\n\n| Task | Time |\n| --- | --- |\n| **Review** | 3:30 |\n\n`ready` [Calendar](https://example.test/calendar) [Unsafe](javascript:alert)";
  render(<MessageBody text={text} mine={false} color="black" />);
  expect(screen.getByRole("heading").textContent).toBe("Friday");
  expect(screen.getByText("Time:").parentElement?.textContent).toBe("Time: 3:30");
  expect(screen.getByText("ready")).toBeTruthy();
  expect(screen.getAllByRole("button")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button"));
  expect(open).toHaveBeenCalledWith("https://example.test/calendar");
});
it("keeps authored user text literal", () => {
  render(<MessageBody text="**My words**" mine color="black" />);
  expect(screen.getByText("**My words**")).toBeTruthy();
});
