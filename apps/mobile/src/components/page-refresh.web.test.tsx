// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PageRefreshIndicator, PageRefreshMark } from "./page-refresh";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => ({ Platform: { OS: "web" }, RefreshControl: () => null }));
vi.mock("sonner-native", () => ({ toast: { error: vi.fn() } }));
vi.mock("../theme", () => ({ useTheme: () => ({ ink: "black" }) }));

const refresh = { refreshing: true, refresh: async () => {}, enabled: true };

it("keeps the scrollable content React Native Web passes through its refresh control", () => {
  render(
    <PageRefreshIndicator refresh={refresh}>
      <section aria-label="Conversations">Inbox</section>
    </PageRefreshIndicator>,
  );
  expect(screen.getByRole("region", { name: "Conversations" }).textContent).toBe("Inbox");
});

it("draws no mark in the browser, which has no pull gesture", () => {
  const { container } = render(<PageRefreshMark refreshing />);
  expect(container.childElementCount).toBe(0);
});
