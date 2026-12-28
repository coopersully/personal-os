// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { NoticeLayer } from "./notice-layer.web";
import { Sheet } from "./sheet.web";

const h = vi.hoisted(() => ({ width: 1440 }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-dom", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react-dom");
});
vi.mock("react-native", () => ({
  Modal: ({ children, transparent }: PropsWithChildren<{ transparent?: boolean }>) => (
    <div role="dialog" data-panel={!!transparent}>
      {children}
    </div>
  ),
  View: ({ children, style }: PropsWithChildren<{ style?: { width?: number } }>) => (
    <div data-width={style?.width}>{children}</div>
  ),
  useWindowDimensions: () => ({ width: h.width, height: 900 }),
}));
vi.mock("../theme", () => ({
  radius: { panel: 20 },
  useTheme: () => ({ canvas: "#fff" }),
}));
afterEach(cleanup);

const panel = () => screen.getByRole("dialog").dataset.panel;

it("draws a sheet as a panel in a wide window, and across a narrow one", () => {
  h.width = 1440;
  const { rerender } = render(<Sheet presentationStyle="pageSheet">Filters</Sheet>);
  expect(panel()).toBe("true");
  expect(screen.getByText("Filters")).toHaveAttribute("data-width", "640");
  h.width = 390;
  rerender(<Sheet presentationStyle="pageSheet">Filters</Sheet>);
  expect(panel()).toBe("false");
  h.width = 1440;
  rerender(<Sheet presentationStyle="fullScreen">Filters</Sheet>);
  expect(panel()).toBe("false");
});

it("keeps notices in a layer above the sheets and takes it away with them", () => {
  const { container, unmount } = render(<NoticeLayer>Saved</NoticeLayer>);
  const layer = screen.getByText("Saved");
  expect(container).not.toContainElement(layer);
  expect(Number(layer.style.zIndex)).toBeGreaterThan(9999);
  unmount();
  expect(layer).not.toBeInTheDocument();
});
